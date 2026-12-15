// Isolated test with disposable validator and bridge keys and a mock token.
import {collect} from './production.mjs'
import {relay} from './relay.mjs'
import {outbox} from './outbox.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {packBinding} from './boundary.mjs'
import {ethers as e} from 'ethers'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import ganache from 'ganache'
import solc from 'solc'
import assert from 'node:assert/strict'
import test from 'node:test'

const require=createRequire(import.meta.url)
const read=f=>readFileSync(f.startsWith('@')?require.resolve(f):new URL('../../'+f,import.meta.url),'utf8')
const source='Gh0stInstantLockbox.sol',fixtures='test/FastReserveCases.sol'
const settings={viaIR:true,optimizer:{enabled:true,runs:200},evmVersion:'shanghai',
  outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}
const result=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',settings,
 sources:{[source]:{content:read(source)},[fixtures]:{content:read(fixtures)}}}),
 {import:f=>({contents:read(f)})}))
assert.deepEqual((result.errors||[]).filter(e=>e.severity==='error'),[])

import {createHash} from 'node:crypto'
import {epochId,withdrawal,aggregate,handover,rosterCommitment} from './instant.mjs'
import {keyDigests,chain} from '../../../../evm/epoch-certificate.mjs'
const noble=createRequire(new URL('../../../../evm/package.json',import.meta.url))
const {ml_dsa65:a,ml_dsa87:b}=await import(noble.resolve('@noble/post-quantum/ml-dsa.js'))
const {slh_dsa_shake_256s:c}=await import(noble.resolve('@noble/post-quantum/slh-dsa.js'))
const sha3_256=x=>createHash('sha3-256').update(x).digest()
const hex=s=>Buffer.from(s,'hex'),tag=s=>Buffer.from(s)
const cat=Buffer.concat, sha=(...parts)=>sha3_256(cat(parts))
const u64=i=>{const x=Buffer.alloc(8);x.writeBigUInt64LE(BigInt(i));return x}
function certificate(box,recipient){
  const members=Array.from({length:12},()=>[a.keygen(),b.keygen(),c.keygen()])
  const keys={legacy:cat(members.map(([k])=>cat([Buffer.of(1),k.publicKey]))),
              category:cat(members.map(([,m,s])=>cat([m.publicKey,s.publicKey])))}
  const first=100, parent='11'.repeat(32),network=hex(chain)
  const pin={first,parent,...keyDigests(keys,12)}

  const user=a.keygen(),txd=tag('ARQ_TX_V1')
  const sender=sha(tag('ARQ_ACCOUNT_V1'),Buffer.of(1),user.publicKey)
  const tx=cat([Buffer.of(1,0),network,sender,u64(1),u64(0),u64(1100),u64(70000),u64(1),u64(0),
    Buffer.of(10),e.getBytes(box),e.getBytes(recipient),u64(1000000000),u64(0)])
  const sig=a.sign(cat([txd,tx]),user.secretKey,{context:txd})
  assert(a.verify(sig,cat([txd,tx]),user.publicKey,{context:txd}))
  const body=cat([tx,Buffer.of(1),sig])
  const length=Buffer.alloc(4)
  length.writeUInt32LE(body.length)
  const header=cat([tag('ARQ_LOCAL_COMMIT_V2'),u64(first),u64(0),length,body])
  const fields=cat([hex(parent),sha(body),hex('33'.repeat(32))])
  const ctx=tag('ARQ_CAT5_BLOCK_V1'),domain=tag('ARQ_VOTE_V1')
  const statement=cat([ctx,network,hex(pin.roster),u64(first),u64(0),fields,u64(1),Buffer.of(1)])
  const block=sha(tag('ARQ_LOCAL_BLOCK_V1'),hex(pin.committee),fields)
  const legacy=[],strong=[]
  for(let i=4;i<12;i++){
    const [k,m,s]=members[i]
    const v=cat([domain,network,hex(pin.committee),u64(first),u64(0),Buffer.of(2,i,0,1),block])
    legacy.push(cat([Buffer.of(i,0,1),a.sign(v,k.secretKey,{context:domain})]))
    const msg=cat([statement,Buffer.of(i)])
    strong.push(cat([msg,b.sign(msg,m.secretKey,{context:ctx}),c.sign(msg,s.secretKey,{context:ctx})]))
  }
  const pack=(l=legacy,r=strong)=>cat([header,Buffer.of(l.length),...l,Buffer.of(r.length),...r])
  return {pack,keys,pin,legacy,strong,commit:{height:first,parent,root:'33'.repeat(32)}}
}

test('instant withdrawal with local Category 5 checks and one EVM release',async tcase=>{
  const dev=ganache.provider({chain:{chainId:4663},logging:{quiet:true}})
  try{
    const provider=new e.BrowserProvider(dev,undefined,{cacheTimeout:-1})
    provider.pollingInterval=15
    const [treasury,one,two,three,customer,other]=await Promise.all([0,1,2,3,4,5].map(i=>provider.getSigner(i)))
    const names=result.contracts[source]
    const mocks=result.contracts[fixtures]
    async function deploy(artifact,...args){
      const f=new e.ContractFactory(artifact.abi,artifact.evm.bytecode.object,treasury)
      return (await f.deploy(...args)).waitForDeployment()
    }
    const sent=async tx=>assert.equal((await (await tx).wait()).status,1)
    const t='0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'
    await dev.request({method:'evm_setAccountCode',params:[t,'0x'+mocks.ReserveTestToken.evm.deployedBytecode.object]})
    const token=new e.Contract(t,mocks.ReserveTestToken.abi,treasury)
    const unit=10n**18n,ops=Array.from({length:12},()=>e.Wallet.createRandom())
    const seats=ops.map(k=>k.address)
    const factory=new e.ContractFactory(names.Gh0stInstantLockbox.abi,
      names.Gh0stInstantLockbox.evm.bytecode.object,treasury)
    const predicted=e.getCreateAddress({from:treasury.address,nonce:await treasury.getNonce()})
    const {pack,keys,pin,legacy,strong,commit}=certificate(predicted,customer.address)
    const args=[seats,epochId(pin),pin.first,treasury.address,4n*unit,unit,2n*unit]
    const box=await deploy(names.Gh0stInstantLockbox,...args)
    assert.equal(box.target,predicted)
    await assert.rejects(factory.deploy([seats[1],...seats.slice(1)],...args.slice(1)))
    const second=await deploy(names.Gh0stInstantLockbox,seats,rosterCommitment(pin),0,treasury.address,10n*unit,unit,2n*unit)
    const disabled=new e.Contract(await second.verifier(),names.Gh0stAttestations.abi,treasury)
    assert.equal(await disabled.first(),0n)
    await assert.rejects(second.setPaused.staticCall(false))
    const binding=handover(pin,second.target,disabled.target)
    const eightSeats=ops.slice(0,8).sort((x,y)=>BigInt(x.address)<BigInt(y.address)?-1:1)
    const approvals=await Promise.all(eightSeats.map(k=>k.signTypedData(binding.domain,binding.types,binding.value)))
    const fields=['0x'+pin.committee,'0x'+pin.roster,pin.first,'0x'+pin.parent]
    const packed=packBinding(binding,seats,[...approvals].reverse())
    assert.equal(packed,e.concat(approvals))
    assert.throws(()=>packBinding(binding,seats,approvals.slice(1)))
    assert.throws(()=>packBinding(binding,seats,[approvals[1],...approvals.slice(1)]))
    assert.throws(()=>packBinding({...binding,value:{...binding.value,parent:e.id('fork')}},seats,approvals))
    const bindArgs=[...fields,packed]
    await assert.rejects(disabled.connect(one).bind.staticCall(...bindArgs))
    await assert.rejects(disabled.bind.staticCall(...fields,e.concat(approvals.slice(1))))
    await assert.rejects(disabled.bind.staticCall(e.id('changed'),...bindArgs.slice(1)))
    await assert.rejects(disabled.bind.staticCall(...fields.slice(0,3),e.id('fork'),bindArgs[4]))
    await assert.rejects(disabled.bind.staticCall(...fields,e.concat([approvals[1],...approvals.slice(1)])))
    await sent(disabled.bind(...bindArgs))
    assert.equal(await disabled.epoch(),epochId(pin))
    await assert.rejects(disabled.bind.staticCall(...bindArgs))
    await sent(token.mint(treasury.address,10n*unit))
    for(const x of [box,second]){
      await sent(token.approve(x.target,5n*unit))
      await assert.rejects(x.deposit.staticCall(unit,e.id('entry')))
      await assert.rejects(x.connect(one).setPaused.staticCall(false))
      await sent(x.setPaused(false))
      await assert.rejects(x.deposit.staticCall((await x.capacity())+unit,e.id('entry')))
      await sent(x.deposit(4n*unit,e.id('entry')))
    }
    const now=(await provider.getBlock('latest')).timestamp
    const route={verifier:await box.verifier(),box:box.target,epoch:epochId(pin),generation:await box.generation()}
    const derive=(data=pack(),r=route,tip=commit)=>withdrawal(data,keys,pin,tip,r,now+180,now)
    assert.throws(()=>derive(pack(legacy.slice(1))))
    assert.throws(()=>derive(pack(legacy,strong.slice(1))))
    const damaged=pack();damaged[damaged.length-1]^=1
    assert.throws(()=>derive(damaged))
    assert.throws(()=>derive(pack(),{...route,box:second.target}),/wrong lockbox/)
    assert.throws(()=>derive(pack(),route,{...commit,root:'00'.repeat(32)}),/different finalized/)
    const request=derive()
    assert.equal(request.value.recipient,customer.address)
    assert.equal(request.value.units,1000000000n)
    const sign=(req,keys)=>Promise.all(keys.map(k=>k.signTypedData(req.domain,req.types,req.value)))
    const start=performance.now()
    // Recheck the archive separately for every signer. A single process simulates
    // the seats, with no network or block confirmation in this measurement.
    const attest=k=>{
      const local=derive()
      return k.signTypedData(local.domain,local.types,local.value)
    }
    const eight=await Promise.all(ops.slice(4).map(attest))
    const proof=aggregate(request,seats,eight)
    const elapsed=performance.now()-start
    const signatures=[...await Promise.all(ops.slice(0,4).map(attest)),...eight]
    assert.throws(()=>aggregate(request,seats,signatures.slice(0,7)))
    assert.throws(()=>aggregate(request,seats,[...signatures.slice(0,7),signatures[0]]))
    const reject=p=>assert.rejects(box.release.staticCall(p))
    await reject(e.dataSlice(proof,0,647))
    await reject(e.concat([e.dataSlice(proof,0,647),e.dataSlice(proof,192,257)]))
    await reject(e.concat([e.dataSlice(proof,0,647),...(await sign(request,[e.Wallet.createRandom()]))]))
    for(const index of [31,50,89,116,158,191]){
      const altered=e.getBytes(proof);altered[index]^=1
      await reject(altered)
    }
    await assert.rejects(second.release.staticCall(proof))
    for(const i of [0,4,8]){
      const remaining=signatures.filter((_,j)=>j<i||j>=i+4)
      await box.connect([one,two,three][i/4]).release.staticCall(aggregate(request,seats,remaining))
    }
    // Synthetic quorum messages isolate the escrow checks from certificate parsing.
    async function synthetic(overrides){
      const q={...request,value:{...request.value,...overrides}}
      return aggregate(q,seats,await sign(q,ops.slice(0,8)))
    }
    for(const change of [{height:99},{expiry:now-1},{expiry:now+600},{units:1000000001n},
      {recipient:e.ZeroAddress},{epoch:e.id('other')},{box:second.target},{token:one.address}]){
      await reject(await synthetic(change))
    }
    const packets=[1,2].map(host=>({host,rows:eight.slice((host-1)*4,host*4).map((signature,i)=>({seat:host*4+i,signature}))}))
    assert.throws(()=>collect(request,seats,[packets[0],packets[0]]))
    assert.throws(()=>collect(request,seats,[packets[0],{...packets[1],host:0}]))
    assert.throws(()=>collect({...request,value:{...request.value,units:1n}},seats,packets))
    const checked=collect(request,seats,[{host:0,rows:[{}]},...packets])
    const verifier=new e.Contract(route.verifier,names.Gh0stAttestations.abi,provider)
    const payer=new e.Wallet(dev.getInitialAccounts()[two.address.toLowerCase()].secretKey,provider)
    const journal=mkdtempSync(tmpdir()+'/arq-outbox-')
    tcase.after(()=>rmSync(journal,{recursive:true,force:true}))
    const job={box,verifier,seats,request,signatures:checked,fromBlock:0}
    await assert.rejects(relay({...job,submit:outbox(journal,payer,box,1n)}),/gas ceiling/)
    const paid=await relay({...job,submit:outbox(journal,payer,box,10n**18n)})
    const receipt=await provider.getTransactionReceipt(paid.hash)
    const retried=await relay({...job,signatures:[],submit:()=>assert.fail('duplicate payout')})
    assert.deepEqual(paid,retried)
    assert.equal(receipt.status,1)
    assert.equal(await token.balanceOf(customer.address),unit)
    assert.equal(await box.reserve(),3n*unit)
    assert.equal(await box.consumed(request.value.burnId),true)
    assert.equal(await second.reserve(),4n*unit)
    await reject(proof)
    await reject(aggregate(request,seats,signatures.slice(0,8)))
    const next=await synthetic({burnId:e.id('second')})
    await sent(box.setPaused(true))
    await reject(next)
    await sent(box.setPaused(false))
    await reject(next)
    const generation=await box.generation()
    await sent(box.release(await synthetic({generation,burnId:e.id('second')})))
    assert.equal(await box.usedToday(),2n*unit)
    await reject(await synthetic({generation,burnId:e.id('third')}))
    assert.equal(await box.consumed(e.id('third')),false)
    await dev.request({method:'evm_increaseTime',params:[86400]})
    await dev.request({method:'evm_mine',params:[]})
    assert.equal(await box.usedToday(),2n*unit)
    await dev.request({method:'evm_increaseTime',params:[3600]})
    await dev.request({method:'evm_mine',params:[]})
    assert.equal(await box.usedToday(),0n)
    assert.equal(await token.balanceOf(box.target),2n*unit)
    tcase.diagnostic(JSON.stringify({network:'isolated Ganache',mockToken:true,syntheticBurn:true,
      eightLocalChecksSignaturesAndAggregationMs:Math.round(elapsed),releaseGas:Number(receipt.gasUsed),
      proofBytes:e.dataLength(proof),releaseTransactions:1}))
  }finally{await dev.disconnect()}
})
