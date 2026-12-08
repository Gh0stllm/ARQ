// Verify the published mainnet block fixture on a disposable localhost Anvil node.
// Usage from any directory: node replay.cjs path/to/590.commit [loopback RPC URL]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {ethers} = require('ethers');
const solc = require('solc');

const root = path.resolve(__dirname, '../../..');
const url = new URL(process.argv[3] || 'http://127.0.0.1:18549');
assert(url.protocol === 'http:' && url.hostname === '127.0.0.1');
assert(process.argv[2], 'supply the ARQ block 590 commit file');
const archive = fs.readFileSync(process.argv[2]);
assert.equal(createHash('sha256').update(archive).digest('hex'), 'e5b45ba34595e1c7d3b0b0f4f9e82cf0a77fb4b3c00a0355ea918f989ddca831');
const catKeys = fs.readFileSync(path.join(root, 'bin/arq-local-validator/src/mainnet/category5-roster.bin'));
const oldKeys = fs.readFileSync(path.join(root, 'bridge/burn-verifier/src/voting-roster.bin'));

function parseArchive() {
    let offset = 'ARQ_LOCAL_COMMIT_V2'.length + 16;
    const take = n => {const b = archive.subarray(offset, offset + n); offset += n; assert.equal(b.length, n); return b;};
    take(take(4).readUInt32LE());
    const legacy = [], strong = [];
    const count = take(1)[0];
    for (let i = 0; i < count; i++) {
        const seat = take(2).readUInt16LE();
        assert.equal(take(1)[0], 1);
        legacy[seat] = take(3309);
    }
    const signers = take(1)[0];
    for (let i = 0; i < signers; i++) {
        const message = take(203);
        strong[message.at(-1)] = {message, ml: take(4627), slh: take(29792)};
    }
    assert.equal(offset, archive.length);
    return {legacy, strong};
}

function compile() {
    assert(solc.version().startsWith('0.8.30+'));
    const input = {language:'Solidity', sources:{'ArqEvmBurnVerifier.sol':{content:fs.readFileSync(path.join(__dirname,'ArqEvmBurnVerifier.sol'),'utf8')}},
        settings:{viaIR:true, optimizer:{enabled:true,runs:200},evmVersion:'cancun',outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}};
    const output = JSON.parse(solc.compile(JSON.stringify(input),{import:name=>({contents:fs.readFileSync(name.startsWith('@') ? require.resolve(name) : path.join(__dirname,name),'utf8')})}));
    assert(!output.errors?.some(x=>x.severity==='error'),JSON.stringify(output.errors));
    return output.contracts;
}

async function main() {
    const provider = new ethers.JsonRpcProvider(url.href, undefined, {cacheTimeout:-1,batchMaxCount:1});
    provider.pollingInterval = 40;
    try {
        assert.match(await provider.send('web3_clientVersion',[]),/anvil/i);
        assert.equal((await provider.getNetwork()).chainId,4663n);
        const signer = await provider.getSigner();
        const contracts = compile();
        const artifact = contracts['ArqEvmBurnVerifier.sol'].ArqEvmBurnVerifier;
        const hub = await new ethers.ContractFactory(artifact.abi,artifact.evm.bytecode.object,signer).deploy();
        await hub.waitForDeployment();
        const slh = new ethers.Contract(await hub.slh(),contracts['Shake256s.sol'].Shake256s.abi,signer);
        const costs = {}; let transactions = 0, peak = 0n;
        async function submit(contract, method, ...args) {
            const tx = await contract[method](...args,{gasLimit:16_770_000});
            const receipt = await tx.wait();
            assert.equal(receipt.status,1);
            costs[method] = (costs[method] || 0n) + receipt.gasUsed;
            peak = receipt.gasUsed > peak ? receipt.gasUsed : peak;
            transactions++;
        }
        const {strong,legacy} = parseArchive();
        for (let seat = 0; seat < 3; seat++) {
            const {message, ml, slh:signature} = strong[seat];
            const statement = message.subarray(0,-1);
            const key = catKeys.subarray(seat*2656,(seat+1)*2656);
            await submit(hub,'record',statement,seat,true,key.subarray(0,2592),ml);
            await submit(hub,'record',statement,seat,false,oldKeys.subarray(seat*1953+1,(seat+1)*1953),legacy[seat]);
            const seed = key.subarray(2592,2624), publicRoot = key.subarray(2624);
            await submit(slh,'begin',seed,publicRoot,message,signature.subarray(0,32));
            let offset = 32;
            const words = n => Array.from({length:n},()=>{const word=signature.subarray(offset,offset+32);offset+=32;return word;});
            for (let tree = 0; tree < 22; tree+=4) await submit(slh,'fors',words(15*Math.min(4,22-tree)));
            for (let layer = 0; layer < 8; layer++) {
                const msg = await slh.wotsMessage(await signer.getAddress());
                const digits = Array.from(msg.slice(2),d=>parseInt(d,16));
                const checksum = digits.reduce((sum,d)=>sum+15-d,0).toString(16).padStart(3,'0');
                digits.push(...Array.from(checksum,d=>parseInt(d,16)));
                const elements = words(67);
                const indices = Array.from({length:67},(_,i)=>i).sort((a,b)=>digits[a]-digits[b]);
                for (let i=0;i<indices.length;i+=20) {
                    const batch=indices.slice(i,i+20);
                    await submit(slh,'wots',batch,batch.map(index=>elements[index]));
                }
                await submit(slh,'auth',words(8));
            }
            assert.equal(offset,signature.length);
            assert(await slh.verified(await slh.proofId(seed,publicRoot,message)));
            assert.equal(await hub.certified(statement),seat===2);
        }
        const total=Object.values(costs).reduce((a,b)=>a+b,0n);
        console.log(JSON.stringify({height:590,transactions,total,peak,costs},(_,v)=>typeof v==='bigint'?String(v):v,2));
    } finally {provider.destroy();}
}
main().catch(error=>{console.error(error.shortMessage||error.message);process.exitCode=1;});
