import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {ethers as e} from 'ethers';
import {prepareAdvance} from './prepare-advance.mjs';
import {fileURLToPath} from 'node:url';

// Run one worker per gas wallet. The launcher holds an exclusive OS lock.
const [certificate,wireFile,jobDir,keyFile,expectedRecipient,expectedUnits]=process.argv.slice(2);
const hubAddress='0x551B77c49c7fc65fe11302aeD38e04a83A426CEB';
const pilotBox='0xa3ef5fe23a59ffcFF0dEca6F89aE3403058c7F44';
const upstream=new e.FetchRequest('https://rpc.mainnet.chain.robinhood.com');
upstream.timeout=9000;
const provider=new e.JsonRpcProvider(upstream,undefined,{cacheTimeout:-1,batchMaxCount:1});
console.log('Checking Robinhood network');
provider.pollingInterval=450;
assert.equal((await provider.getNetwork()).chainId,4663n);
const signer=new e.Wallet(fs.readFileSync(keyFile,'utf8'),provider);
const wire=fs.readFileSync(wireFile),cert=fs.readFileSync(certificate);
const burn=e.hexlify(createHash('sha3-256').update(wire).digest());
assert.equal(wire.length,3481);assert.equal(wire[114],10);
const boxAddress=e.getAddress(e.hexlify(wire.subarray(115,135)));
const fast=boxAddress==='0xDA369b5a2109441e9D74D9E909c65D0a661Ee609';
assert(fast||boxAddress===pilotBox);
assert.equal(e.getAddress(e.hexlify(wire.subarray(135,155))),e.getAddress(expectedRecipient));
assert.equal(BigInt(e.hexlify(Buffer.from(wire.subarray(155,171)).reverse())),BigInt(expectedUnits));
const magic='ARQ_LOCAL_COMMIT_V2';
assert.equal(cert.subarray(0,magic.length).toString(),magic);
let offset=magic.length+16;
const size=cert.readUInt32LE(offset);offset+=4;
assert.deepEqual(cert.subarray(offset,offset+size),wire);offset+=size;
function take(n){const x=cert.subarray(offset,offset+n);assert.equal(x.length,n);offset+=n;return x;}
const legacy=new Map(),votes=new Map();
for(let i=take(1)[0];i--;){const seat=take(2).readUInt16LE();assert.equal(take(1)[0],1);legacy.set(seat,take(3309));}
for(let i=take(1)[0];i--;){const msg=take(203),seat=msg[202];assert(seat<4&&!votes.has(seat));votes.set(seat,{msg,ml:take(4627),slh:take(29792)});}
assert.equal(offset,cert.length);assert(votes.size>=3);
const statement=votes.values().next().value.msg.subarray(0,202);
assert.equal(e.hexlify(statement.subarray(129,161)),burn);
for(const {msg} of votes.values())assert.deepEqual(msg.subarray(0,202),statement);
const cat=fs.readFileSync(new URL('../../bin/arq-local-validator/src/mainnet/category5-roster.bin',import.meta.url));
const old=fs.readFileSync(new URL('../burn-verifier/src/voting-roster.bin',import.meta.url));
const hub=new e.Contract(hubAddress,['function votes(bytes32) view returns(uint8 legacy,uint8 category5)','function certified(bytes) view returns(bool)','function slh() view returns(address)','function record(bytes,uint8,bool,bytes,bytes)'],provider);
console.log('Checking validator hub');
const slh=new e.Contract(await hub.slh(),['function begin(bytes32,bytes32,bytes,bytes32)','function fors(bytes32[])','function wots(uint8[],bytes32[])','function auth(bytes32[])','function wotsMessage(address) view returns(bytes32)','function verified(bytes32) view returns(bool)','function proofId(bytes32,bytes32,bytes) pure returns(bytes32)'],provider);
const box=new e.Contract(boxAddress,['function advance(bytes32,address,uint128)','function release(bytes)','function consumed(bytes32) view returns(bool)','function verifier() view returns(address)','function robinhoodReceiver() view returns(address)','event Released(bytes32 indexed burnId,address indexed recipient,uint256 tokenAmount,uint128 units)'],provider);
console.log('Checking enrolled escrow');
assert.equal(await box.verifier(),hubAddress);if(!fast)assert.equal(await box.robinhoodReceiver(),e.getAddress(expectedRecipient));
const dir=path.join(jobDir,signer.address,burn);fs.mkdirSync(dir,{recursive:true,mode:0o700});
function saved(name,make){const file=path.join(dir,name+'.json');if(!fs.existsSync(file)){const temp=file+'.next';fs.writeFileSync(temp,JSON.stringify(make()),{mode:0o600,flush:true});fs.renameSync(temp,file);const fd=fs.openSync(dir,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}return JSON.parse(fs.readFileSync(file));}
async function send(label,contract,method,args){
  const data=contract.interface.encodeFunctionData(method,args),to=contract.target;
  const file=path.join(dir,label+'.json');
  if(!fs.existsSync(file)){
    const [nonce,minedNonce,gas,gasPrice,balance]=await Promise.all([
      signer.getNonce('pending'),signer.getNonce('latest'),provider.estimateGas({from:signer.address,to,data}),
      provider.send('eth_gasPrice',[]),provider.getBalance(signer.address)
    ]);
    assert.equal(nonce,minedNonce,'unreconciled relayer nonce');
    const price=BigInt(gasPrice),limit=gas*105n/100n+1000n;
    assert(limit*price*2n<=balance,'insufficient relay gas');
    const raw=await signer.signTransaction({type:2,chainId:4663,nonce,to,data,gasLimit:limit,maxFeePerGas:price*2n,maxPriorityFeePerGas:0n,value:0});
    saved(label,()=>raw);
  }
  const raw=saved(label),tx=e.Transaction.from(raw);assert.equal(tx.data,data);assert.equal(tx.to,to);assert.equal(tx.from,signer.address);assert.equal(tx.chainId,4663n);
  let r=await provider.getTransactionReceipt(tx.hash);
  if(!r){if(!await provider.getTransaction(tx.hash)){
    for(let attempt=0;;attempt++){try{await provider.broadcastTransaction(raw);break;}catch(err){if(attempt>=120||!String(err.info?.error?.message??err.error?.message??err.message).includes('less than block base fee'))throw err;await new Promise(r=>setTimeout(r,2000));}}
  }const until=Date.now()+120000;
    do{r=await provider.getTransactionReceipt(tx.hash);if(!r)await new Promise(resolve=>setTimeout(resolve,450));}while(!r&&Date.now()<until);}
  assert(r&&r.status===1,label+' missing or reverted');assert.equal((await provider.getBlock(r.blockNumber)).hash,r.blockHash);console.log(label,tx.hash);return r;
}
let advanceReceipt;
if (fast) {
console.log('Checking certified burn');
    const ready=await prepareAdvance({provider,escrow:boxAddress,verifier:hubAddress,operator:signer.address,
        checkBurn:process.env.ARQ_CHECK_BURN||fileURLToPath(new URL('../../target/release/examples/check_burn',import.meta.url)),certificate});
    if(ready.status==='settled'){console.log('previously settled',burn);provider.destroy();process.exit(0);}
    if(ready.status==='ready'||ready.status==='advanced'){
        if(ready.status==='advanced')assert(fs.existsSync(path.join(dir,'advance.json')),'reconcile external advance');
console.log('Reconciling reserve advance');
        advanceReceipt=await send('advance',box,'advance',[burn,e.getAddress(expectedRecipient),BigInt(expectedUnits)]);
        const asset=new e.Interface(['event Transfer(address indexed from,address indexed to,uint256 value)']);
        const moved=advanceReceipt.logs.filter(l=>l.address.toLowerCase()==='0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559').map(l=>asset.parseLog(l)).filter(ev=>ev?.name==='Transfer'&&ev.args.from===boxAddress&&ev.args.to===e.getAddress(expectedRecipient)&&ev.args.value===BigInt(expectedUnits)*1000000000n);
        assert.equal(moved.length,1);
        saved('paid',()=>({hash:advanceReceipt.hash,block:advanceReceipt.blockNumber,confirmedAt:Date.now(),recipient:expectedRecipient,units:expectedUnits}));
        console.log('paid',advanceReceipt.hash,expectedRecipient,expectedUnits);
    }
    if(process.argv[8]==='advance-only'){provider.destroy();process.exit(0);}
}
const state=await hub.votes(e.keccak256(statement));console.log('verified vote masks',String(state.legacy),String(state.category5),'gas wallet',signer.address);
for(const [seat,{msg,ml,slh:sig}] of votes){
  if(await hub.certified(statement))break;
  const pk=cat.subarray(2656*seat,2656*(seat+1)),bit=1n<<BigInt(seat);
  for(const strong of [true,false]){const mask=await hub.votes(e.keccak256(statement));if(!(mask[strong?1:0]&bit))await send(seat+'-ml-'+strong,hub,'record',[statement,seat,strong,strong?pk.subarray(0,2592):old.subarray(seat*1953+1,(seat+1)*1953),strong?ml:legacy.get(seat)]);}
  const seed=pk.subarray(2592,2624),root=pk.subarray(2624),id=await slh.proofId(seed,root,msg);
  if(await slh.verified(id))continue;
  await send(seat+'-begin',slh,'begin',[seed,root,msg,sig.subarray(0,32)]);
  let pos=32;
  const words=n=>Array.from({length:n},()=>sig.subarray(pos,pos+=32));
  for(let k=0;k<22;k+=4)await send(seat+'-fors-'+k,slh,'fors',[words(15*Math.min(4,22-k))]);
  for(let layer=0;layer<8;layer++){
    const label=seat+'-layer-'+layer;
    const message=fs.existsSync(path.join(dir,label+'.json'))?saved(label):await slh.wotsMessage(signer.address);
    saved(label,()=>message);const digits=Array.from(message.slice(2),x=>parseInt(x,16));
    digits.push(...Array.from(digits.reduce((a,d)=>a+15-d,0).toString(16).padStart(3,'0'),x=>parseInt(x,16)));
    const indices=Array.from({length:67},(_,i)=>i).sort((a,b)=>digits[a]-digits[b]),elements=words(67);
    for(let k=0;k<67;k+=20){const chunk=indices.slice(k,k+20);await send(label+'-wots-'+k,slh,'wots',[chunk,chunk.map(i=>elements[i])]);}
    await send(label+'-auth',slh,'auth',[words(8)]);
  }
  assert.equal(pos,sig.length);assert(await slh.verified(id));
}
assert(await hub.certified(statement));
const r=await send('release',box,'release',[e.concat([statement,wire])]);
const event=r.logs.filter(x=>x.address.toLowerCase()===boxAddress.toLowerCase()).map(x=>box.interface.parseLog(x)).find(x=>x?.name==='Released');
const token='0x2eb2849cDE7957b86d0dFD4B59e450a9F9D15559';
const asset=new e.Interface(['event Transfer(address indexed from,address indexed to,uint256 value)']);
const moved=(advanceReceipt||r).logs.filter(x=>x.address.toLowerCase()===token.toLowerCase()).map(x=>asset.parseLog(x)).filter(x=>x?.name==='Transfer'&&x.args.from===boxAddress&&x.args.to===e.getAddress(expectedRecipient));
assert.equal(moved.length,1);assert.equal(moved[0].args.value,BigInt(expectedUnits)*1000000000n);
assert.equal(event.args.burnId,burn);assert.equal(event.args.recipient,e.getAddress(expectedRecipient));assert.equal(event.args.tokenAmount,BigInt(expectedUnits)*1000000000n);assert(await box.consumed(burn));console.log('released',r.hash,event.args.recipient,e.formatEther(event.args.tokenAmount));provider.destroy();
