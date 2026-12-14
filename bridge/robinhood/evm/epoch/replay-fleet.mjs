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
for(const [k,path] of logs.entries()){
  const lines=read(path,'utf8').split('\n')
  const burns=lines.filter(s=>s.startsWith('burn '))
  assert.equal(burns.length,1)
  const [,slot,parent,root,b64]=burns[0].split(' ')
  const height=Number(slot)
  assert.equal(height,[11,15,7][k])
  records.set(height,{commit:{height,parent,root},archive:Buffer.from(b64,'base64')})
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
    const module=await import(path('epoch.mjs'))
    assert.equal(module.chain,id)
    return {...module,...await import(path('instant.mjs'))}
  }finally{
    for(const name of ['node_modules','epoch.mjs','instant.mjs'])unlinkSync(path(name))
    rmdirSync(work)
  }
}
const {keyDigests,withdrawal,epochId,aggregate,rosterCommitment,handover}=await trialModules()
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
const dev=ganache.provider({wallet:{deterministic:true},chain:{chainId:4663},logging:{quiet:true}})
try{
  const provider=new e.BrowserProvider(dev,undefined,{cacheTimeout:-1})
  provider.pollingInterval=10
  const payer=await provider.getSigner(0)
  const mock=result.contracts[fixture].ReserveTestToken
  const tokenAddress='0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'
  await dev.request({method:'evm_setAccountCode',params:[tokenAddress,'0x'+mock.evm.deployedBytecode.object]})
  const token=new e.Contract(tokenAddress,mock.abi,payer)
  const code=result.contracts[source].Gh0stInstantLockbox
  const signers=Array.from({length:12},()=>e.Wallet.createRandom())
  const seats=signers.map(k=>k.address)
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
  const sign=signers.slice(0,8).sort((a,b)=>BigInt(a.address)<BigInt(b.address)?-1:1)
  const quorum=await Promise.all(sign.map(k=>k.signTypedData(binding.domain,binding.types,binding.value)))
  await send(verifier.bind('0x'+pin.committee,'0x'+pin.roster,pin.first,'0x'+pin.parent,e.concat(quorum)))
  assert.equal(await verifier.epoch(),epochId(pin))
  await send(box.setPaused(false))
  await send(token.mint(payer.address,3n*unit))
  await send(token.approve(box.target,3n*unit))
  for(const client of plan.signers)await send(box.deposit(unit,'0x'+client))
  const route={box:box.target,verifier:await box.verifier(),epoch:epochId(pin),generation:await box.generation()}
  const releases=[]
  let paid=0n
  for(const h of [7,11,15]){
    const {archive,commit}=records.get(h)
    const absent=(h-7)/4
    const voters=signers.filter((k,i)=>Math.floor(i/4)!==absent)
    const now=(await provider.getBlock('latest')).timestamp
    const check=()=>withdrawal(archive,keys,pin,commit,route,now+180,now)
    const req=check()
    assert.equal(req.value.burnId,'0x'+report.get(h).tx)
    assert.equal(req.value.units,BigInt(report.get(h).amount))
    assert.equal(req.value.recipient,'0x'+'55'.repeat(20))
    const t=performance.now()
    const sigs=await Promise.all(voters.map(k=>{
      const {domain,types,value}=check()
      return k.signTypedData(domain,types,value)
    }))
    assert.throws(()=>aggregate(req,seats,sigs.slice(1)),/below quorum/)
    const proof=aggregate(req,seats,sigs)
    const ms=Math.round(performance.now()-t)
    const receipt=await send(box.connect(await provider.getSigner(1+absent)).release(proof))
    await assert.rejects(box.release.staticCall(proof))
    paid+=req.value.units*1000000000n
    assert.equal(await token.balanceOf(req.value.recipient),paid)
    assert.equal(await box.reserve(),3n*unit-paid)
    assert.equal(await token.balanceOf(box.target),3n*unit-paid)
    assert(await box.consumed(req.value.burnId))
    releases.push({height:h,absent,gas:Number(receipt.gasUsed),amount:report.get(h).amount,eightChecksMs:ms})
  }
  audit.signed_transfers-=releases.length
  console.log(JSON.stringify({...audit,chain:id,releases,settlement:'post-run local Ganache with mock deposits and disposable signing keys'},null,2))
}finally{await dev.disconnect()}
