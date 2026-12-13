// Independent verification of the four attested roots on the disposable Qwen network.
// Ordinary precommits and model execution are checked in the Rust replay on the host.
import {ml_dsa87 as ml, ml_dsa65 as wallet} from '@noble/post-quantum/ml-dsa.js'
import {slh_dsa_shake_256s as slh} from '@noble/post-quantum/slh-dsa.js'
import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
const file=name=>readFileSync(new URL('../ops/qwen/consensus/evidence/'+name,import.meta.url),'utf8')
const bytes=name=>Buffer.from(file(name+'.b64'),'base64')
const sha=(...args)=>args.reduce((h,x)=>h.update(x),createHash('sha3-256')).digest()
const chain=Buffer.from('d1f735cb02409ed8ed4f8a25ffa1a7004731fcb8886aa1d1cd853151e4d79adf','hex')
const roster=bytes('roster')
const digest=sha('ARQ_CAT5_ROSTER_V1',chain,roster)
assert.equal(digest.toString('hex'),'1591d17c7f5265387397c81639688e9e1031c6dbcd3af3e5551bde958ca5d863')
assert.equal(roster.length,4*2656)
const block=bytes('block45')
assert.equal(block.subarray(0,19).toString(),'ARQ_LOCAL_COMMIT_V2')
assert.equal(block.readBigUInt64LE(19),45n)
const end=39+block.readUInt32LE(35)
assert.equal(block[end],4)
assert.equal(block.length,end+2+4*3312)
assert.equal(block.at(-1),4)
const body=block.subarray(39,end)
assert.equal(body.subarray(0,15).toString(),'ARQ_QWEN_STEP_1')
assert.deepEqual(body.subarray(15,47),chain)
assert.equal(body.readBigUInt64LE(47),45n)
assert.equal(body[87],1)
assert.deepEqual(body.subarray(47,55),block.subarray(19,27))
assert.equal(body[120],4)
assert.equal(body[121],4)
const parent=body.subarray(55,87)
const root=Buffer.from('66bf44f2acd77cfb006e0d70f69f80960dba633b6aa19694c518d8a0bb673e3c','hex')
assert.equal(root.length,32)
// Bind the signed step to its original prompt and the exact resumed sequence.
// The two-account balances can be reconstructed from the fixed workload below.
const request=bytes('open')
assert.deepEqual(sha(request),body.subarray(88,120))
assert.deepEqual(request.subarray(2,34),chain)
assert.equal(request.subarray(167,182).toString(),'ARQ_QWEN_OPEN_1')
assert.equal(request[182],40)
assert.equal(request[183],6)
const input=request.subarray(182,-3310)
const source=name=>readFileSync(new URL('../crates/state/src/'+name,import.meta.url))
const code=sha(source('qwen_chunks.txt'),source('qwen_decode.py'))
const model='b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897'
const runtime='9dfd06783e12d2d03db426fa77497f380acea847b8b3ce1c24b9d6b11b401e9b'
function encodeIds(ids){
  const buf=Buffer.alloc(4*ids.length)
  ids.forEach((id,i)=>buf.writeUInt32LE(id,4*i))
  return buf
}
assert.deepEqual(input.subarray(2),encodeIds([785,1156,5779,10250,5109,525]))
assert.equal(request.subarray(115,147).toString('hex'),model)
function jobRoot(native,ids){
  return sha('ARQ_QWEN_EXECUTION_V1',Buffer.from(native,'hex'),model,runtime,code,
             'ARQ_QWEN_STATE_1',Buffer.from([1]),sha(request),input,Buffer.from([ids.length]),encodeIds(ids))
}
// The trial wallet uses the existing ML-DSA-65 transaction policy.
// Category 5 pairs sign the block independently of transaction authorization.
const pk=bytes('sender-public')
const sender=sha('ARQ_ACCOUNT_V1',Buffer.of(1),pk)
const receiver=Buffer.from('6d8bfe01b50e9f8d6df6bef89a432e8fb2d30f805884db32f42b82b34bcb8d92','hex')
const domain=Buffer.from('ARQ_TX_V1')
function checkWallet(raw,nonce,h,gas,action){
  assert.equal(raw.readUInt16LE(0),1)
  assert.deepEqual(raw.subarray(2,34),chain)
  assert.deepEqual(raw.subarray(34,66),sender)
  assert.equal(raw.readBigUInt64LE(66),BigInt(nonce))
  assert.equal(raw.readBigUInt64LE(74),0n)
  assert.equal(raw.readBigUInt64LE(82),BigInt(h))
  assert.equal(raw.readBigUInt64LE(90),BigInt(gas))
  assert.deepEqual(raw.subarray(98,114),le(1,16))
  assert.equal(raw[114],action)
  assert.equal(raw.at(-3310),1)
  const message=Buffer.concat([domain,raw.subarray(0,-3310)])
  assert(wallet.verify(raw.subarray(-3309),message,pk,{context:domain}))
}
function le(value,width=8){
  const b=Buffer.alloc(width)
  b.writeUIntLE(value,0,Math.min(width,6))
  return b
}
checkWallet(request,50,43,4980000,3)
assert.deepEqual(request.subarray(147,163),le(0,16))
assert.equal(request.readUInt32LE(163),request.length-3310-167)
assert.equal(body.readUInt32LE(122),body.length-126)
assert.equal(body.subarray(126,147).toString(),'ARQ_TRANSFER_BATCH_V1')
assert.equal(body[147],3)
let cursor=148
for(let i=0;i<3;i++){
  const length=body.readUInt32LE(cursor)
  assert.equal(length,3473)
  const raw=body.subarray(cursor+4,cursor+4+length)
  checkWallet(raw,57+i,45,7000,1)
  assert.deepEqual(raw.subarray(115,147),receiver)
  assert.deepEqual(raw.subarray(147,163),le(1,16))
  cursor+=4+length
}
assert.equal(cursor,body.length)
// Registration, three bootstrap transfers, 34 uploads, three payments per
// later block, and one fixed-cost inference call at height 43.
function nativeRoot(height,calls=1,inferenceFees=4980000){
  const supply=1000000000000
  const transfers=3+Math.min(34,height-4)+3*Math.max(0,height-38)
  const fees=7978+5773*transfers+inferenceFees
  const a=sha('ARQ_LEAF_V1',sender,le(supply-fees-transfers,16),le(transfers+calls+1),
              le(0),Buffer.of(1,1),pk)
  const b=sha('ARQ_LEAF_V1',receiver,le(transfers,16),le(0),le(0),Buffer.of(0))
  assert(Buffer.compare(sender,receiver)<0)
  return sha('ARQ_STATE_V1',chain,le(height),le(supply,16),le(fees,16),le(2,4),
             sha('ARQ_BRANCH_V1',a,b)).toString('hex')
}
const parentBase=nativeRoot(44)
const childBase=nativeRoot(45)
const ids=[220,17,11,220,18,11,220,20]
assert.deepEqual(jobRoot(parentBase,ids.slice(0,4)),parent)
assert.deepEqual(jobRoot(childBase,ids),root)
assert.notDeepEqual(jobRoot(childBase,[...ids.slice(0,-1),21]),root)
const context=Buffer.from('ARQ_CAT5_BLOCK_V1')
const seen=new Set()
for(let i=0;i<4;i++){
  const vote=bytes('vote'+i)
  assert.equal(vote.length,34622)
  const seat=vote[202]
  assert(seat<4&&!seen.has(seat))
  seen.add(seat)
  const msg=Buffer.concat([context,chain,digest,block.subarray(19,35),parent,sha(body),root,
                           le(3*5773),Buffer.from([1,seat])])
  assert.deepEqual(vote.subarray(0,203),msg)
  const key=roster.subarray(seat*2656,(seat+1)*2656)
  assert(ml.verify(vote.subarray(203,4830),msg,key.subarray(0,2592),{context}))
  assert(slh.verify(vote.subarray(4830),msg,key.subarray(2592),{context}))
}
console.log('Staging height 45, four Category 5 pairs verified',sha(body).toString('hex'),root.toString('hex'))

// Rebuild each logged commitment independently from the two-account workload.
// Inputs to this check are the measured job IDs and token logs. Only the
// resume example above includes a full, independently verifiable certificate.
const sweepCalls=new Map([
  [43,sha(request).toString('hex')],
  [50,'b48c37788254a12e4ffaca00d5b374b16dbebf1a5a63f328f1f800cfa4a9a078'],
  [64,'2415f91baaeaf7a805611b205798b3a0c5217dbe554be46000a22e19ed7c0cf3'],
  [71,'c0187bfa5e1fcdf005bb58662a405375207dde401c431ffc0195759f0779cd2e']
])
let height=4, calls=0, fees=0, job, parts=0
function openJob(hash,prompt,limit){
  assert.equal(parts,34)
  assert(!job||job.tokens.length===job.limit)
  assert.match(hash,/^[a-f0-9]{64}$/)
  assert(limit>=1&&limit<=240&&prompt.length>=1&&prompt.length<=80)
  calls++
  fees+=100000+80000*prompt.length+110000*limit
  job={hash,prompt,limit,tokens:[]}
}
for(const name of ['upload','sweep','endurance','confirm']){
  const rows=file(name+'.jsonl').trim().split('\n').map(line=>JSON.parse(line))
  assert.equal(rows[0].chain,chain.toString('hex'))
  assert.equal(rows[0].model,model)
  const prompts=rows.find(x=>x.event==='workload')?.prompts
  const jobs=rows.filter(x=>x.event==='job')
  for(const row of rows){
    if(row.event!=='slot'&&row.event!=='upload')continue
    assert.equal(row.height,++height)
    if(row.event==='upload'){
      assert.equal(row.part,parts++)
      assert.equal(row.payments,1)
    }else{
      assert.equal(row.payments,3)
      if(sweepCalls.has(height)){
        const first=height===43
        openJob(sweepCalls.get(height),first?[785,1156,5779,10250,5109,525]:[785],first?40:240)
      }else if(row.phase==='prefill'){
        const next=jobs.shift()
        openJob(next.request,prompts[next.index],next.count)
      }
      assert.equal(row.count,row.tokens.length)
      if(row.count){
        assert.equal(row.cursor,job.tokens.length)
        job.tokens.push(...row.tokens)
        assert(job.tokens.length<=job.limit)
      }
    }
    const state=job?Buffer.concat([Buffer.of(1),Buffer.from(job.hash,'hex'),
      Buffer.of(job.limit,job.prompt.length),encodeIds(job.prompt),
      Buffer.of(job.tokens.length),encodeIds(job.tokens)]):Buffer.of(0,parts)
    const native=Buffer.from(nativeRoot(height,calls,fees),'hex')
    const value=sha('ARQ_QWEN_EXECUTION_V1',native,model,runtime,code,'ARQ_QWEN_STATE_1',state)
    assert.equal(value.toString('hex'),row.root,'state mismatch at '+height)
  }
  assert.equal(jobs.length,0)
  assert(!job||job.tokens.length===job.limit)
  assert.equal(rows.at(-1).height,height)
}
console.log('Reconstructed staging roots from height 5 through',height,'across',calls,'signed jobs')
