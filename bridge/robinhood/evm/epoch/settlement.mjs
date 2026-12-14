// Local only. Disposable keys, a mock token and a private Anvil instance.
// No RPC parameter, live funding, external signer or production proof input.
import {readFileSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {createRequire} from 'node:module'
import {setTimeout as sleep} from 'node:timers/promises'
import {ethers} from 'ethers'
import solc from 'solc'
import assert from 'node:assert/strict'
import {createHash,randomBytes} from 'node:crypto'
import {compile} from './build.mjs'
import {chain,keyDigests} from '../../../../evm/epoch-certificate.mjs'
const require=createRequire(import.meta.url)
const noble=createRequire(new URL('../../../../evm/package.json',import.meta.url))
const {ml_dsa65:a,ml_dsa87:b}=await import(noble.resolve('@noble/post-quantum/ml-dsa.js'))
const {slh_dsa_shake_256s:c}=await import(noble.resolve('@noble/post-quantum/slh-dsa.js'))
const cat=Buffer.concat, tag=s=>Buffer.from(s), hex=s=>Buffer.from(s.replace(/^0x/,''),'hex')
const sha=(...parts)=>createHash('sha3-256').update(cat(parts)).digest()
const u=(n,size=8)=>{const x=Buffer.alloc(size);x.writeBigUInt64LE(BigInt(n));return x}
const network=hex(chain),domain=tag('ARQ_VOTE_V1'),ctx=tag('ARQ_CAT5_BLOCK_V1')
const tokenAddress='0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'
const members=Array.from({length:12},()=>[a.keygen(),b.keygen(),c.keygen()])
const keys={legacy:cat(members.map(([k])=>cat([Buffer.of(1),k.publicKey]))),
            category:cat(members.map(([,m,s])=>cat([m.publicKey,s.publicKey])))}
const pin={...keyDigests(keys,12),first:1000}
const verifier=compile(keys,pin)
const read=name=>readFileSync(name.startsWith('@')?require.resolve(name):new URL('../../'+name,import.meta.url),'utf8')
const shared=process.argv.includes('--shared')
const src=['test/FastReserveCases.sol','evm/Shake256s.sol','Gh0stSharedReserve.sol']
const result=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',
 sources:Object.fromEntries(src.map(name=>[name,{content:read(name)}])),
 settings:{viaIR:true,optimizer:{enabled:true,runs:200},evmVersion:'cancun',
 outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}}),
 {import:name=>({contents:read(name)})}))
assert.deepEqual(result.errors?.filter(e=>e.severity==='error')||[],[])
const mock=result.contracts[src[0]].ReserveTestToken
const lock=result.contracts['Gh0stFastLockbox.sol'].Gh0stFastLockbox
const api=result.contracts[src[1]].Shake256s.abi
const socket=createServer()
await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve))
const port=socket.address().port
await new Promise(resolve=>socket.close(resolve))
const node=spawn('anvil',['--silent','--host','127.0.0.1','--port',String(port),'--chain-id','4663',
 '--hardfork','cancun','--no-mining','--accounts','3'],{stdio:'ignore'})
node.on('error',e=>console.error(e.message))
const rpc=new ethers.JsonRpcProvider('http://127.0.0.1:'+port,4663,{staticNetwork:true,cacheTimeout:-1,batchMaxCount:1})
rpc.pollingInterval=20
const usage={}
let peak=0n
try{
  await sleep(500)
  assert.equal(node.exitCode,null)
  assert.match(await rpc.send('web3_clientVersion',[]),/anvil/i)
  assert.equal(await rpc.send('eth_chainId',[]),'0x1237')
  assert.equal(await rpc.getBlockNumber(),0)
  await rpc.send('evm_setAutomine',[true])
  const signer=await rpc.getSigner(0), owner=await signer.getAddress()
  const recipient=await (await rpc.getSigner(1)).getAddress()
  async function mined(name,tx){
    const r=await tx.wait()
    assert.equal(r.status,1)
    usage[name]??={count:0,gas:0}
    usage[name].count++
    usage[name].gas+=Number(r.gasUsed)
    peak=peak>r.gasUsed?peak:r.gasUsed
  }
  async function deploy(name,artifact,...args){
    const f=new ethers.ContractFactory(artifact.abi,artifact.evm.bytecode.object,signer)
    const contract=await f.deploy(...args,{gasLimit:16_770_000})
    await mined(name,contract.deploymentTransaction())
    return contract
  }
  const submit=async(contract,name,...args)=>mined(name,await contract[name](...args,{gasLimit:16_770_000}))
  await rpc.send('anvil_setCode',[tokenAddress,'0x'+mock.evm.deployedBytecode.object])
  const token=new ethers.Contract(tokenAddress,mock.abi,signer)
  const hub=await deploy('verifier',verifier)
  const slh=new ethers.Contract(await hub.slh(),api,signer)
  const legacy=await deploy('box',lock,await hub.getAddress(),owner,owner)
  let box=legacy,pool=legacy,other
  const operators=Array.from({length:3},()=>ethers.Wallet.createRandom())
  if(shared){
    const code=result.contracts[src[2]]
    pool=await deploy('pool',code.Gh0stSharedReserve,owner,operators.map(x=>x.address))
    box=await deploy('pooledBox',code.Gh0stPooledLockbox,hub.target,pool.target)
    other=await deploy('secondBox',code.Gh0stPooledLockbox,hub.target,pool.target)
  }
  assert.equal(await box.verifier(),await hub.getAddress())
  const unit=10n**18n
  const user=a.keygen()
  const sender=sha(tag('ARQ_ACCOUNT_V1'),Buffer.of(1),user.publicKey)
  if(shared){
    await submit(token,'mint',owner,10n*unit)
    await submit(token,'approve',legacy.target,8n*unit)
    await submit(legacy,'fund',8n*unit)
    await submit(legacy,'withdrawLiquidity',2n*unit)
    assert.equal(await legacy.available(),6n*unit)
    await submit(token,'approve',pool.target,2n*unit)
    await submit(pool,'fund',2n*unit)
    for(const route of [box,other]){
      await submit(pool,'configure',route.target,unit)
      await submit(token,'approve',route.target,unit)
      await submit(route,'deposit',unit,sender)
    }
    assert.equal(await legacy.available()+await pool.available(),8n*unit)
  }else{
    await submit(token,'mint',owner,3n*unit)
    await submit(token,'approve',await box.getAddress(),3n*unit)
    await submit(box,'fund',2n*unit)
    await submit(box,'deposit',unit,sender)
  }
  const tx=cat([Buffer.of(1,0),network,sender,u(1),u(0),u(1100),u(70000),u(1,16),
    Buffer.of(10),hex(await box.getAddress()),hex(recipient),u(1000000000,16)])
  const txd=tag('ARQ_TX_V1')
  const sig=a.sign(cat([txd,tx]),user.secretKey,{context:txd})
  assert(a.verify(sig,cat([txd,tx]),user.publicKey,{context:txd}))
  const wire=cat([tx,Buffer.of(1),sig]),burn=sha(wire)
  const fields=cat([randomBytes(32),burn,randomBytes(32)])
  const statement=cat([ctx,network,hex(pin.roster),u(pin.first),u(0),fields,u(5981),Buffer.of(1)])
  const proof=cat([statement,wire])
  const block=sha(tag('ARQ_LOCAL_BLOCK_V1'),hex(pin.committee),fields)
  const stale=Buffer.from(statement);u(999).copy(stale,81)
  assert.equal(await hub.certified(stale),false)
  await assert.rejects(box.release.staticCall(proof))
  if(shared){
    const deadline=BigInt((await rpc.getBlock('latest')).timestamp)+3600n
    const types={Advance:['address box','bytes32 burnId','address recipient','uint128 units',
      'uint64 deadline','uint64 epoch'].map(item=>{const [type,name]=item.split(' ');return {type,name}})}
    const domain={name:'GH0ST reserve',version:'1',chainId:4663,verifyingContract:pool.target}
    const approval={box:box.target,burnId:burn,recipient,units:1000000000,deadline,epoch:1}
    const signatures=await Promise.all(operators.map(k=>k.signTypedData(domain,types,approval)))
    const args=[box.target,burn,recipient,1000000000,deadline]
    await assert.rejects(pool.advance.staticCall(...args,signatures[0],signatures[0]))
    await assert.rejects(pool.advance.staticCall(other.target,...args.slice(1),signatures[0],signatures[2]))
    await assert.rejects(pool.advance.staticCall(box.target,burn,owner,...args.slice(3),signatures[0],signatures[1]))
    for(let i=0;i<3;i++)await pool.advance.staticCall(...args,signatures[i],signatures[(i+1)%3])
    await submit(pool,'advance',...args,signatures[0],signatures[2])
    await assert.rejects(pool.advance.staticCall(...args,signatures[0],signatures[1]))
    await assert.rejects(pool.withdrawLiquidity.staticCall(2n*unit))
    await submit(pool,'configure',box.target,0)
    assert.equal(await pool.available(),unit)
  }else{
    await submit(box,'advance',burn,recipient,1000000000)
    await assert.rejects(box.advance.staticCall(burn,recipient,1000000000))
  }
  assert.equal(await pool.outstanding(),unit)
  assert.equal(await token.balanceOf(recipient),unit)
  for(let seat=4;seat<12;seat++){
    const [k,m,s]=members[seat]
    const payload=cat([domain,network,hex(pin.committee),u(pin.first),u(0),Buffer.of(2,seat,0,1),block])
    const message=cat([statement,Buffer.of(seat)])
    const ml=b.sign(message,m.secretKey,{context:ctx})
    const signature=Buffer.from(c.sign(message,s.secretKey,{context:ctx}))
    await submit(hub,'record',statement,seat,true,m.publicKey,ml)
    await submit(hub,'record',statement,seat,false,k.publicKey,a.sign(payload,k.secretKey,{context:domain}))
    await assert.rejects(hub.record.staticCall(statement,seat,true,m.publicKey,ml))
    assert.equal(await hub.certified(statement),false)
    const seed=s.publicKey.subarray(0,32),publicRoot=s.publicKey.subarray(32)
    await submit(slh,'begin',seed,publicRoot,message,signature.subarray(0,32))
    let offset=32
    const words=n=>Array.from({length:n},()=>{const word=signature.subarray(offset,offset+32);offset+=32;return word})
    for(let tree=0;tree<22;tree+=4)await submit(slh,'fors',words(15*Math.min(4,22-tree)))
    for(let layer=0;layer<8;layer++){
      const msg=await slh.wotsMessage(owner)
      const digits=Array.from(msg.slice(2),d=>parseInt(d,16))
      digits.push(...Array.from(digits.reduce((sum,d)=>sum+15-d,0).toString(16).padStart(3,'0'),d=>parseInt(d,16)))
      const elements=words(67)
      const indices=Array.from({length:67},(_,i)=>i).sort((i,j)=>digits[i]-digits[j])
      for(let i=0;i<67;i+=20){
        const batch=indices.slice(i,i+20)
        await submit(slh,'wots',batch,batch.map(index=>elements[index]))
      }
      await submit(slh,'auth',words(8))
    }
    assert.equal(offset,signature.length)
    assert(await slh.verified(await slh.proofId(seed,publicRoot,message)))
    assert.equal(await hub.certified(statement),seat===11)
    if(seat===10)await assert.rejects(box.release.staticCall(proof))
    console.log('dual signatures verified',seat-3)
  }
  const altered=Buffer.from(proof)
  altered[202+135]^=1
  await assert.rejects(box.release.staticCall(altered))
  await submit(box,'release',proof)
  if(shared){
    assert.equal(await legacy.available(),6n*unit)
    assert.equal(await other.reserve(),unit)
    assert.equal(await token.balanceOf(other.target),unit)
    assert.equal(await token.allowance(box.target,pool.target),0n)
    assert.equal(await token.balanceOf(box.target),0n)
    assert.equal((await pool.routes(box.target)).used,0n)
    assert.equal(await pool.spent(burn),true)
  }
  assert.equal(await pool.outstanding(),0n)
  assert.equal(await pool.available(),2n*unit)
  assert.equal(await box.reserve(),0n)
  assert.equal(await box.consumed(burn),true)
  assert.equal(await token.balanceOf(recipient),unit)
  assert.equal(await token.balanceOf(pool.target),2n*unit)
  await assert.rejects(box.release.staticCall(proof))
  console.log(JSON.stringify({network:'isolated Anvil',mockToken:true,syntheticBurn:true,shared,peak:Number(peak),usage}))
} finally {
  rpc.destroy()
  if(node.exitCode===null)node.kill()
}
