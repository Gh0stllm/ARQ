import assert from 'node:assert/strict';
import {createBeaconConfig} from '@lodestar/config';
import {mainnetChainConfig} from '@lodestar/config/networks';
import {Lightclient} from '@lodestar/light-client';
import {LightclientSpec} from '@lodestar/light-client/spec';
import {ssz} from '@lodestar/types';
import {Trie} from '@ethereumjs/trie';
import {decodeRlp, encodeRlp, getBytes, hexlify, keccak256, toBeHex} from 'ethers';

// Ethereum weak-subjectivity bootstrap. Both ChainSafe and PublicNode returned
// this root at this slot on 2026-12-08. Never accept a checkpoint from a proof.
export const checkpoint={slot:15823616,root:'0xa60e5dbf194016f9f3663dd2a26ad9090a7b8a4b6b2789e1176b40096d307afe'};
const genesis={genesisTime:1606824023,genesisValidatorsRoot:'0x4b363db94e286120d76eb905340fdd4e54bfe9f06bf33ff6cf5ad27f511bfe95'};
const config=createBeaconConfig(mainnetChainConfig,getBytes(genesis.genesisValidatorsRoot));
export const historyAddress='0x0000F90827F1C53a10cb7A02335B175320002935';
const period=slot=>Math.floor(slot/8192);
function decode(value,type,slot){
    const fork=config.getForkName(Number(slot));
    assert.equal(value.version,fork,'wrong Ethereum fork');
    return ssz[fork][type].fromJson(value.data);
}
export async function finalizedExecution(bootstrap,committeeUpdates,finality,currentSlot=Math.floor((Date.now()/1000-genesis.genesisTime)/12)) {
    assert(Number.isSafeInteger(currentSlot) && currentSlot>=checkpoint.slot);
    const b=decode(bootstrap,'LightClientBootstrap',bootstrap.data.header.beacon.slot);
    assert.equal(b.header.beacon.slot,checkpoint.slot);
    // Public Lodestar initialization checks the trusted SSZ root, execution branch,
    // and committee membership branch before exposing a usable store.
    await Lightclient.initializeFromCheckpointRoot({config,genesisData:genesis,checkpointRoot:getBytes(checkpoint.root),
        transport:{getBootstrap:async()=>({data:b})}});
    const spec=new LightclientSpec(config,{allowForcedUpdates:false},b);
    const u=decode(finality,'LightClientFinalityUpdate',finality.data.attested_header.beacon.slot);
    const first=period(checkpoint.slot),last=period(u.signatureSlot);
    assert(last>=first && last-first<=12 && committeeUpdates.length===last-first,'incomplete committee handoff');
    for(const [i,raw] of committeeUpdates.entries()) {
        const next=decode(raw,'LightClientUpdate',raw.data.attested_header.beacon.slot);
        assert.equal(period(next.signatureSlot),first+i);
        assert(next.syncAggregate.syncCommitteeBits.getTrueBitIndexes().length>=342);
        spec.onUpdate(currentSlot,next);
    }
    assert(u.finalizedHeader.beacon.slot>checkpoint.slot && u.syncAggregate.syncCommitteeBits.getTrueBitIndexes().length>=342);
    spec.onFinalityUpdate(currentSlot,u);
    const h=spec.store.finalizedHeader;
    assert.deepEqual(ssz.phase0.BeaconBlockHeader.hashTreeRoot(h.beacon),ssz.phase0.BeaconBlockHeader.hashTreeRoot(u.finalizedHeader.beacon));
    return {slot:h.beacon.slot,blockNumber:Number(h.execution.blockNumber),blockHash:hexlify(h.execution.blockHash),
        stateRoot:hexlify(h.execution.stateRoot),receiptsRoot:hexlify(h.execution.receiptsRoot),
        participants:u.syncAggregate.syncCommitteeBits.getTrueBitIndexes().length};
}

// EIP-2935 recognizes a bounded window of Ethereum ancestors under the authenticated state.
export async function assertionReceiptsRoot(finalized,number,encodedHeader,accountNodes,storageNodes) {
    const header=decodeRlp(encodedHeader);
    assert(Array.isArray(header) && header.length>=20 && header.length<=24 && BigInt(header[8])===BigInt(number));
    const hash=keccak256(encodedHeader);
    if(number===finalized.blockNumber){assert.equal(hash,finalized.blockHash);assert.equal(header[5],finalized.receiptsRoot);return header[5];}
    assert(Number.isSafeInteger(number) && number>=finalized.blockNumber-8191 && number<finalized.blockNumber,'outside authenticated history window');
    const trie=new Trie();
    async function leaf(root,key,nodes){
        assert(nodes.length>0 && nodes.length<=64 && nodes.every(n=>getBytes(n).length<=65536));
        const value=await trie.verifyProof(getBytes(root),getBytes(keccak256(key)),nodes.map(n=>getBytes(n)));
        assert(value!==null,'missing history record');
        return decodeRlp(hexlify(value));
    }
    const account=await leaf(finalized.stateRoot,historyAddress,accountNodes);
    assert(Array.isArray(account) && account.length===4 && getBytes(account[2]).length===32);
    const saved=await leaf(account[2],toBeHex(number%8191,32),storageNodes);
    assert.equal(toBeHex(BigInt(saved),32),hash,'assertion block is not a finalized ancestor');
    return header[5];
}
export function encodeHeader(h){
    const q=x=>BigInt(x)===0n?'0x':toBeHex(BigInt(x));
    const fields=[h.parentHash,h.sha3Uncles,h.miner,h.stateRoot,h.transactionsRoot,h.receiptsRoot,h.logsBloom,
        q(h.difficulty),q(h.number),q(h.gasLimit),q(h.gasUsed),q(h.timestamp),h.extraData,h.mixHash,h.nonce];
    if(h.baseFeePerGas!=null)fields.push(q(h.baseFeePerGas));
    if(h.withdrawalsRoot!=null)fields.push(h.withdrawalsRoot);
    for(const k of ['blobGasUsed','excessBlobGas'])if(h[k]!=null)fields.push(q(h[k]));
    for(const k of ['parentBeaconBlockRoot','requestsHash','blockAccessListHash'])if(h[k]!=null)fields.push(h[k]);
    const wire=encodeRlp(fields);assert.equal(keccak256(wire),h.hash);return wire;
}

export function ancestralReceiptsRoot(finalized,number,headers) {
    assert(Number.isSafeInteger(number) && number>=0 && number<=finalized.blockNumber);
    assert.equal(headers.length,finalized.blockNumber-number+1);
    assert(headers.length<=8192,'oversize ancestor proof');
    let parent=finalized.blockHash;
    for(const [i,wire] of headers.entries()){
        assert(getBytes(wire).length<=4096);
        assert.equal(keccak256(wire),parent,'Ethereum ancestry mismatch');
        const fields=decodeRlp(wire);
        assert(Array.isArray(fields) && fields.length>=20 && fields.length<=24);
        assert.equal(BigInt(fields[8]),BigInt(finalized.blockNumber-i));
        if(i===headers.length-1)return fields[5];
        parent=fields[0];
    }
}
