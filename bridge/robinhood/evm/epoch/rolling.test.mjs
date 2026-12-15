import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync as read} from 'node:fs'
import ganache from 'ganache'
import {ethers as e} from 'ethers'
import {compileRolling,source} from './rolling-build.mjs'
import {aggregate,epochId,handover,rosterCommitment} from './instant.mjs'
import {packBinding} from './boundary.mjs'
const pin=JSON.parse(read(new URL('../../../../ops/failover/mainnet-release.json',import.meta.url)))
const c=compileRolling(true)
const u=10n**18n
test('rolling wallet and payout limits, quorum, replay and cutover',async()=>{
 const dev=ganache.provider({chain:{chainId:4663},logging:{quiet:true},miner:{timestampIncrement:0}})
 try{
  const p=new e.BrowserProvider(dev,undefined,{cacheTimeout:-1})
  p.pollingInterval=12
  const [admin,a,b]=await Promise.all([0,1,2].map(i=>p.getSigner(i)))
  const ops=Array.from({length:12},()=>e.Wallet.createRandom()),seats=ops.map(k=>k.address)
  const inst=c['Gh0stInstantLockbox.sol'],mock=c['test/FastReserveCases.sol'].ReserveTestToken
  const token='0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'
  await dev.request({method:'evm_setAccountCode',params:[token,'0x'+mock.evm.deployedBytecode.object]})
  const erc=new e.Contract(token,mock.abi,admin)
  const deploy=async(art,...args)=>(await new e.ContractFactory(art.abi,art.evm.bytecode.object,admin).deploy(...args)).waitForDeployment()
  const sent=async tx=>(await tx).wait()
  const advance=async sec=>{await dev.request({method:'evm_increaseTime',params:[sec]});await dev.request({method:'evm_mine',params:[]})}
  const sign=async q=>Promise.all(ops.slice(0,8).map(k=>k.signTypedData(q.domain,q.types,q.value)))
  async function bind(box){
   const v=new e.Contract(await box.verifier(),inst.Gh0stAttestations.abi,admin)
   const q=handover(pin,box.target,v.target)
   const sigs=await sign(q)
   await sent(v.bind('0x'+pin.committee,'0x'+pin.roster,pin.first,'0x'+pin.parent,packBinding(q,seats,sigs)))
  }
  const old=await deploy(inst.Gh0stInstantLockbox,seats,rosterCommitment(pin),0,admin.address,10n*u,u,2n*u)
  await bind(old)
  await sent(old.setPaused(false))
  const box=await deploy(c[source].Gh0stRollingLockbox,old.target,seats,rosterCommitment(pin))
  assert.equal(await box.paused(),true)
  assert.equal(await box.capacity(),8000000n*u)
  await assert.rejects(box.setPaused.staticCall(false))
  await bind(box)
  await assert.rejects(box.setPaused.staticCall(false))
  await sent(old.setPaused(true))
  await assert.rejects(box.connect(a).setPaused.staticCall(false))
  await sent(box.setPaused(false))
  const alias=x=>'0x4152512d45564d2d30303031'+x.address.slice(2)
  for(const user of [a,b]){
   await sent(erc.mint(user.address,200000n*u))
   await sent(erc.connect(user).approve(box.target,200000n*u))
  }
  const entry=box.connect(a).deposit
  await assert.rejects(entry.staticCall(u,alias(b)))
  await sent(entry(60000n*u,alias(a)))
  await advance(100)
  await sent(entry(40000n*u,alias(a)))
  await assert.rejects(entry.staticCall(1000000000n,alias(a)))
  await sent(box.connect(b).deposit(100000n*u,alias(b)))
  assert.equal(await box.depositedToday(a.address),100000n*u)
  const types={Withdrawal:['bytes32 arq','address box','address token','bytes32 epoch','uint64 generation','uint64 height','bytes32 root','bytes32 burnId','address recipient','uint128 units','uint64 expiry'].map(x=>{const [type,name]=x.split(' ');return {type,name}})}
  const domain={name:'GH0ST instant',version:'1',chainId:4663,verifyingContract:await box.verifier()}
  const proof=async(i,n)=>{
   const q={domain,types,value:{arq:'0x'+pin.chain,box:box.target,token,epoch:epochId(pin),generation:2,height:90000+i,root:e.id('root'),burnId:e.id('burn'+i),recipient:a.address,units:n*1000000000n,expiry:(await p.getBlock('latest')).timestamp+120}}
   return aggregate(q,seats,await sign(q))
  }
  await assert.rejects(box.release.staticCall(await proof(20,10001n)))
  for(let i=0;i<10;i++){
   const data=await proof(i,10000n)
   const r=await sent(box.release(data))
   assert.equal(r.status,1)
   await assert.rejects(box.release.staticCall(data))
  }
  await assert.rejects(box.release.staticCall(await proof(21,1n)))
  assert.equal(await box.reserve(),100000n*u)
  await advance(86299)
  assert.equal(await box.depositedToday(a.address),100000n*u)
  await advance(1)
  assert.equal(await box.depositedToday(a.address),40000n*u)
  assert.equal(await box.usedToday(),100000n*u)
  await advance(100)
  assert.equal(await box.depositedToday(a.address),0n)
  assert.equal(await box.usedToday(),0n)
  assert.equal(await erc.balanceOf(old.target),0n)
 }finally{await dev.disconnect()}
})
