// Isolated only. Replace the chain constant in private copies of the verifiers
// and in the in-memory contract build. Never submit a production transaction.
import {ethers as e} from 'ethers'
import {readFileSync as read,writeFileSync,mkdtempSync,symlinkSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {outbox} from './outbox.mjs'
import {relay,delivery} from './relay.mjs'
import solc from 'solc'
import ganache from 'ganache'
import {chain as main} from '../../../../evm/epoch-certificate.mjs'

const require=createRequire(import.meta.url)
const url=p=>new URL(p,import.meta.url)
const [ledger,...logs]=process.argv.slice(2)
assert.equal(logs.length,3)
const audit=JSON.parse(execFileSync('python3',['-B',fileURLToPath(url('../../../../ops/failover/check_fleet.py')),
  '--threshold','8',...logs],{encoding:'utf8'}))
const net=join(ledger,'net')
const plan=JSON.parse(read(join(net,'plan.json')))
const id=plan.chain
assert(plan.instant && plan.fresh && plan.voting_threshold===8 && /^[a-f0-9]{64}$/.test(id) && id!==main)
const records=new Map()
const report=new Map()
const approvals=[],gaps=[],events=[]
const seats=Array(12).fill(null)
function survivors(h){
  const absent=(h-7)/4
  const rows=approvals.filter(r=>r.h===h&&Math.floor(r.i/4)!==absent)
  assert.equal(new Set(rows.map(r=>r.i)).size,8)
  assert.equal(rows.length,8)
  const [start,end]=gaps[absent]
  for(const r of rows)assert(start<r.signed&&r.signed<=r.collected&&r.collected<end,'collection outside outage')
  return rows.sort((a,b)=>BigInt(a.addr)<BigInt(b.addr)?-1:1)
}
for(const [k,path] of logs.entries()){
  const lines=read(path,'utf8').split('\n')
  gaps.push(lines.find(s=>s.startsWith('host gap ')).split(' ').slice(3).map(Number))
  for(const s of lines.filter(s=>s.startsWith('events ')))events.push(...JSON.parse(s.slice(7)))
  for(const s of lines.filter(s=>s.startsWith('approval '))){
    const [i,h,expiry,signed,raw,collected]=JSON.parse(s.slice(9))
    const [addr,sig,bind]=raw.split(' ')
    assert.equal(Math.floor(i/4),k)
    seats[i]??=e.getAddress(addr)
    assert.equal(e.getAddress(addr),seats[i])
    approvals.push({i,h,expiry,signed,addr,sig,bind,collected})
  }
  const burns=lines.filter(s=>s.startsWith('burn '))
  assert.equal(burns.length,1)
  const fields=burns[0].split(' ')
  assert.equal(fields.length,5,'Keep launcher diagnostics separate from certificate stdout')
  const [,slot,parent,root,b64]=fields
  const archive=Buffer.from(b64,'base64')
  assert.equal(archive.toString('base64')===b64,true,'Malformed certificate encoding')
  assert.equal(archive.length,41+3481+8*(3312+34622),'Incomplete eight-seat staging burn')
  const height=Number(slot)
  assert.equal(height,[11,15,7][k])
  records.set(height,{commit:{height,parent,root},archive})
  for(const row of lines.filter(s=>s.startsWith('payments '))){
    for(const [,h,,,amount,tx] of JSON.parse(row.slice(9)))report.set(h,{amount,tx})
  }
}

async function trialModules(){
  const work=mkdtempSync(join(tmpdir(),'arq-escrow-'))
  const path=f=>join(work,f)
  try{
    symlinkSync(fileURLToPath(url('../../../../evm/node_modules')),path('node_modules'),'dir')
    const source=read(url('../../../../evm/epoch-certificate.mjs'),'utf8')
    assert.equal(source.split(main).length,2)
    writeFileSync(path('epoch.mjs'),source.replace(main,id))
    writeFileSync(path('instant.mjs'),read(url('instant.mjs'),'utf8')
      .replace('../../../../evm/epoch-certificate.mjs','./epoch.mjs'))
    for(const file of ['worker.mjs','relay.mjs','outbox.mjs'])writeFileSync(path(file),read(url(file)))
    const module=await import(path('epoch.mjs'))
    assert.equal(module.chain,id)
    return {...module,...await import(path('instant.mjs')),...await import(path('worker.mjs'))}
  }finally{
    for(const name of ['node_modules','epoch.mjs','instant.mjs','worker.mjs','relay.mjs','outbox.mjs'])unlinkSync(path(name))
    rmdirSync(work)
  }
}
const {keyDigests,withdrawal,epochId,aggregate,rosterCommitment,handover,worker}=await trialModules()
const keys={legacy:Buffer.concat(Array.from({length:12},(_,i)=>read(join(net,'public','vote-'+i)))),
  category:read(join(ledger,'bin/arq-local-validator/src/mainnet/category5-roster.bin'))}
const pin={...keyDigests(keys,12),first:7,parent:records.get(7).commit.parent}
assert.equal(pin.roster,plan.roster)
const source='Gh0stInstantLockbox.sol',fixture='test/FastReserveCases.sol'
const load=f=>read(f.startsWith('@')?require.resolve(f):url('../../'+f),'utf8').replaceAll(main,id)
const result=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',
  sources:{[source]:{content:load(source)},[fixture]:{content:load(fixture)}},
  settings:{viaIR:true,optimizer:{enabled:true,runs:200},evmVersion:'shanghai',
    outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}}),
  {import:f=>({contents:load(f)})}))
assert.deepEqual((result.errors||[]).filter(x=>x.severity==='error'),[])
const dev=ganache.provider({wallet:{deterministic:true},chain:{chainId:4663,time:new Date((survivors(7)[0].expiry-240)*1000)},logging:{quiet:true}})
try{
  const provider=new e.BrowserProvider(dev,undefined,{cacheTimeout:-1})
  provider.pollingInterval=10
  const payer=await provider.getSigner(0)
  const mock=result.contracts[fixture].ReserveTestToken
  const tokenAddress='0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'
  await dev.request({method:'evm_setAccountCode',params:[tokenAddress,'0x'+mock.evm.deployedBytecode.object]})
  const token=new e.Contract(tokenAddress,mock.abi,payer)
  const code=result.contracts[source].Gh0stInstantLockbox
  assert.equal(new Set(seats).size,12)
  assert.equal(approvals.length,36)
  const unit=10n**18n
  const box=await new e.ContractFactory(code.abi,code.evm.bytecode.object,payer).deploy(
    seats,rosterCommitment(pin),0,payer.address,10n*unit,unit,2n*unit)
  await box.waitForDeployment()
  assert.equal(box.target.toLowerCase(),'0xe78a0f7e598cc8b0bb87894b0f60dd2a88d6a8ab')
  assert.equal(await box.ARQ(),'0x'+id)
  const send=async tx=>{const r=await (await tx).wait();assert.equal(r.status,1);return r}
  const verifier=new e.Contract(await box.verifier(),result.contracts[source].Gh0stAttestations.abi,payer)
  assert.equal(await verifier.first(),0n)
  await assert.rejects(box.setPaused.staticCall(false))
  const binding=handover(pin,box.target,verifier.target)
  const quorum=survivors(7).map(({i,bind})=>{
    assert.equal(e.verifyTypedData(binding.domain,binding.types,binding.value,bind),seats[i])
    return bind
  })
  await send(verifier.bind('0x'+pin.committee,'0x'+pin.roster,pin.first,'0x'+pin.parent,e.concat(quorum)))
  assert.equal(await verifier.epoch(),epochId(pin))
  await send(box.setPaused(false))
  await send(token.mint(payer.address,3n*unit))
  await send(token.approve(box.target,3n*unit))
  for(const client of plan.signers)await send(box.deposit(unit,'0x'+client))
  const route={box:box.target,verifier:await box.verifier(),epoch:epochId(pin),generation:await box.generation()}
  const releases=[]
  const dir=mkdtempSync(join(tmpdir(),'arq-test-outbox-'))
  const output=mkdtempSync(join(tmpdir(),'arq-test-receipts-'))
  const files=[join(output,'status.json')]
  const gasPayer=new e.Wallet(Object.values(dev.getInitialAccounts())[1].secretKey,provider)
  const nonceBefore=await gasPayer.getNonce()
  const realBroadcast=provider.broadcastTransaction.bind(provider)
  let interrupted,repeat=false
  provider.broadcastTransaction=async raw=>{
    if(!interrupted){interrupted=raw;throw Error('test lost connection')}
    if(!repeat){assert.equal(raw,interrupted);repeat=true}
    return realBroadcast(raw)
  }
  let paid=0n
  for(const h of [7,11,15]){
    const {archive,commit}=records.get(h)
    const absent=(h-7)/4
    const voters=survivors(h)
    const expiry=voters[0].expiry
    await dev.request({method:'evm_setTime',params:[(expiry-220)*1000]})
    await dev.request({method:'evm_mine',params:[]})
    const now=(await provider.getBlock('latest')).timestamp
    const req=withdrawal(archive,keys,pin,commit,route,expiry,now)
    assert.equal(req.value.burnId,'0x'+report.get(h).tx)
    assert.equal(req.value.units,BigInt(report.get(h).amount))
    assert.equal(req.value.recipient,'0x'+'55'.repeat(20))
    const sigs=voters.map(({sig,i,expiry:exp})=>{
      assert.equal(exp,expiry)
      assert.equal(e.verifyTypedData(req.domain,req.types,req.value,sig),seats[i])
      return sig
    })
    const final=Math.max(...events.filter(([i,height])=>height===h&&Math.floor(i/4)!==absent).map(row=>row[2]))
    const collectedMs=Math.round(1000*(Math.max(...voters.map(v=>v.collected))-final))
    const proof=aggregate(req,seats,sigs)
    const sendFromJournal=outbox(dir,gasPayer,box)
    let receipt
    const job={box,verifier,seats,request:req,signatures:sigs,fromBlock:0,submit:async tx=>{
      assert(!receipt,'duplicate send')
      return receipt=await sendFromJournal(tx,req.value.burnId)
    }}
    await assert.rejects(relay({...job,signatures:sigs.slice(1)}),/below quorum/)
    await assert.rejects(relay({...job,signatures:[...sigs.slice(1),sigs[1]]}),/duplicate/)
    if(!absent)await assert.rejects(relay(job),/test lost connection/)
    // Reopen the journal, including after a lost broadcast.
    const create=()=>worker({box,verifier,seats,keys,pin,payer:gasPayer,fromBlock:0,journal:dir,output})
    const runner=create(),ids=voters.map(v=>v.i)
    const status=()=>JSON.parse(read(join(output,'status.json')))
    await assert.rejects(runner.health(h,[...ids.slice(1),ids[1]]))
    assert.equal(status().active,false)
    await runner.health(h,ids)
    assert.equal(status().signers,8)
    assert.equal(status().generation,'2')
    const work={archive,commit,expiry,signatures:sigs}
    const result=await runner.process(work)
    receipt=await provider.getTransactionReceipt(result.hash)
    const file=join(output,report.get(h).tx+'.json')
    files.push(file)
    assert.deepEqual(JSON.parse(read(file)),result)
    assert.equal(result.escrow,box.target)
    assert.equal(result.burn,report.get(h).tx)
    assert.deepEqual(await create().process({...work,signatures:[],expiry:now-1}),result)
    files.push(join(dir,req.value.burnId+'.signed'))
    assert.equal(result.hash,receipt.hash)
    assert.deepEqual(await relay({...job,signatures:[]}),result)
    assert.throws(()=>delivery(box,receipt,{...req.value,recipient:e.ZeroAddress}))
    assert.throws(()=>delivery(box,{status:1,to:box.target,logs:receipt.logs.filter(l=>l.address===box.target)},req.value))
    await assert.rejects(box.release.staticCall(proof))
    paid+=req.value.units*1000000000n
    assert.equal(await token.balanceOf(req.value.recipient),paid)
    assert.equal(await box.reserve(),3n*unit-paid)
    assert.equal(await token.balanceOf(box.target),3n*unit-paid)
    assert(await box.consumed(req.value.burnId))
    releases.push({height:h,absent,gas:Number(receipt.gasUsed),amount:report.get(h).amount,collectedMs})
  }
  assert(repeat)
  assert.equal(await gasPayer.getNonce(),nonceBefore+3)
  for(const file of files)unlinkSync(file)
  rmdirSync(dir);rmdirSync(output)
  audit.identical_signed_retry=true
  audit.signed_transfers-=releases.length
  console.log(JSON.stringify({...audit,chain:id,releases,settlement:'post-run local Ganache with mock deposits, simulated clock and eight remote test signatures per burn'},null,2))
}finally{await dev.disconnect()}
