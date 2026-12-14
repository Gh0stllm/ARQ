// Run against the pinned source revision. This verifies staging state and signatures,
// not factual correctness, wall-clock measurements or the production validator roster.
import {ml_dsa87 as ml, ml_dsa65 as wallet} from '@noble/post-quantum/ml-dsa.js'
import {slh_dsa_shake_256s as slh} from '@noble/post-quantum/slh-dsa.js'
import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'

const read = path => readFileSync(new URL('../'+path,import.meta.url))
const revision=process.argv[2]??'v2'
assert(['v2','v3','v4','v5','v51','v52','v53','v55','v57'].includes(revision))
const dir = 'ops/qwen/tune/'+(revision==='v2'?'':revision+'/')
const data = file => read(dir+'evidence/'+file)
const rows = name => data(name+'.jsonl').toString().trim().split('\n').map(s=>JSON.parse(s))
const sha = (...parts) => parts.reduce((h,x)=>h.update(x),createHash('sha3-256')).digest()
const hex = s => Buffer.from(s,'hex')
const le = (x,n=8) => {const b=Buffer.alloc(n); b.writeUIntLE(x,0,Math.min(n,6)); return b}
const ids = tokens => Buffer.concat(tokens.map(x=>le(x,4)))
const {chain:chainId,roster:publicKeys,sender_key,receiver} = JSON.parse(data('public.json'))
const chain=hex(chainId), roster=hex(publicKeys), pk=hex(sender_key), recipient=hex(receiver)
const rosterHash=sha('ARQ_CAT5_ROSTER_V1',chain,roster)
const sender=sha('ARQ_ACCOUNT_V1',Buffer.of(1),pk)
const context=Buffer.from('ARQ_CAT5_BLOCK_V1')
const model=JSON.parse(read(dir+'candidate/manifest.json')).model
const portable=name=>read('crates/state/src/portable/'+name+'.rs')
const code=sha(data('chunks.txt'),portable('kernel'),portable('layout'))
const uploads=rows('upload'), events=rows('slots')
const cases=revision==='v57'?['new/smart','v4/unseen/b_gas','v3/holdout/w_balance','heldout/rh','v3/holdout/b_release']:revision==='v55'?['new/smart','v4/unseen/b_gas','new/cut','new/wire','v3/holdout/b_release']:revision==='v53'?['new/smart','v4/unseen/b_gas','v5/check/w_safe','v5/check/b_deposit','v5/check/b_redeem']:revision==='v52'?['v4/unseen/b_gas','v5/check/w_native','v5/check/w_safe','v5/check/b_deposit','v5/check/b_redeem']:revision==='v51'?['v5/check/b_fee','v5/check/w_native','v5/check/w_safe','v5/check/b_deposit','v5/check/b_redeem']:revision!=='v2'?['guard_eth','alias','inbound','destroy','g_planet']:['mode','privacy','security','deposit','return']
const answers=rows(['v51','v52','v53','v55','v57'].includes(revision)?'portable':revision==='v2'?'second':'probes')
const mac=rows('mac-full')
const pinned={v2:'d9f1933072fb3c80adfd7727b9ef2f778085e951756392fdf6bca86923b1a5b1',
              v3:'6ef65305875ea8970794b82407fadf7fa2be875ee3517edbbacc3c9ac91ea191',
              v4:'de8f5365343e006e5e19b5245551f4b0b70eb374ac09fbc8a88140c0510e5989',
              v5:'f532aa1130504d58d4414f184baec75243b8ff48ea53f0af2b6f4b5cf9b6c102',
              v51:'23b07c60bc92fa418319a0911e997e56e5509122a231e45dbd676dd3b4b27376',
              v52:'0c61886d36bf9c0af5754fd911f8230330f092ecca23456f09681248f879f3a8',
              v53:'f2d84d73776020e84412d906031968c4a173fd5b6158204c6206209550d02b1f',
              v55:'63987341b2a64d1803f992092e5cfb4ec404500e1a688123538f18278915a33c',
              v57:'e399441d042cff1f3002d2bda993e54b1db9433a672ee4b1c28d4d623fc826ba'}
assert.equal(chainId,pinned[revision])
assert.equal(uploads[0].chain,chainId)
assert(uploads[0].chain!=='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f')
assert.equal(JSON.parse(read(dir+'candidate/manifest.json')).bytes,1107409472)
assert.equal(rosterHash.toString('hex'),uploads[0].roster)
assert.equal(uploads[0].model,model)
assert.equal(events[0].model,model)
assert.equal(events[0].chain,chainId)
assert.equal(roster.length,4*2656)
assert.equal(mac.length,5)
let transfers=3, calls=0, inferenceFees=0, job=null, height=4
function stateRoot(){
  const supply=1000000000000
  const fees=7978+5773*transfers+inferenceFees
  const a=sha('ARQ_LEAF_V1',sender,le(supply-fees-transfers,16),le(transfers+calls+1),
              le(0),Buffer.of(1,1),pk)
  const b=sha('ARQ_LEAF_V1',recipient,le(transfers,16),le(0),le(0),Buffer.of(0))
  const ordered=Buffer.compare(sender,recipient)<0?[a,b]:[b,a]
  const native=sha('ARQ_STATE_V1',chain,le(height),le(supply,16),le(fees,16),le(2,4),sha('ARQ_BRANCH_V1',...ordered))
  const state=job?Buffer.concat([Buffer.of(1),job.hash,job.input,Buffer.of(job.tokens.length),ids(job.tokens)]):
                  Buffer.of(0,Math.min(34,height-4))
  return sha('ARQ_QWEN_EXECUTION_V1',native,model,'ARQ_PORTABLE_20_V1',code,'ARQ_QWEN_STATE_1',state)
}
let parent
for(const row of uploads.filter(x=>x.event==='upload')){
  assert.equal(row.height,++height)
  assert.equal(row.part,height-5)
  transfers++
  parent=stateRoot()
  assert.equal(parent.toString('hex'),row.root)
}
assert.equal(height,38)
function checkTx(raw,action,gas){
  assert.equal(raw.readUInt16LE(0),1)
  assert.deepEqual(raw.subarray(2,34),chain)
  assert.deepEqual(raw.subarray(34,66),sender)
  assert.equal(raw.readBigUInt64LE(66),BigInt(1+calls+transfers))
  assert.equal(raw.readBigUInt64LE(74),0n)
  assert.equal(raw.readBigUInt64LE(82),BigInt(height))
  assert.equal(raw.readBigUInt64LE(90),BigInt(gas))
  assert.deepEqual(raw.subarray(98,114),le(1,16))
  assert.equal(raw[114],action)
  assert.equal(raw.at(-3310),1)
  const domain=Buffer.from('ARQ_TX_V1')
  assert(wallet.verify(raw.subarray(-3309),Buffer.concat([domain,raw.subarray(0,-3310)]),pk,{context:domain}))
}

function checkVotes(block,body,end,gas,root){
  assert.equal(block[end],4)
  const start=end+1+4*3312
  assert.equal(block[start],4)
  const seen=new Set()
  for(let i=0;i<4;i++){
    const vote=block.subarray(start+1+i*34622,start+1+(i+1)*34622)
    const seat=vote[202]
    assert(seat<4&&!seen.has(seat))
    seen.add(seat)
    const msg=Buffer.concat([context,chain,rosterHash,block.subarray(19,35),
                             parent,sha(body),root,le(gas),Buffer.of(1,seat)])
    assert.deepEqual(vote.subarray(0,203),msg)
    const key=roster.subarray(seat*2656,(seat+1)*2656)
    assert(ml.verify(vote.subarray(203,4830),msg,key.subarray(0,2592),{context}))
    assert(slh.verify(vote.subarray(4830),msg,key.subarray(2592),{context}))
  }
}
const records=data('certificates.bin')
let offset=0
for(const row of events.filter(r=>r.event==='slot')){
  assert.equal(row.height,++height)
  const end=39+records.readUInt32LE(offset+35)
  const length=end+2+4*(3312+34622)
  const block=records.subarray(offset,offset+length)
  assert.equal(block.length,length)
  offset+=length
  assert.equal(block.subarray(0,19).toString(),'ARQ_LOCAL_COMMIT_V2')
  assert.equal(block.readBigUInt64LE(19),BigInt(height))
  const body=block.subarray(39,end)
  let payments=body, gas=3*5773
  if(row.output.length){
    assert.equal(row.decision,'ready')
    assert.equal(row.output.length,20)
    assert.equal(body.subarray(0,15).toString(),'ARQ_QWEN_STEP_2')
    assert.deepEqual(body.subarray(15,47),chain)
    assert.equal(body.readBigUInt64LE(47),BigInt(height))
    assert.deepEqual(body.subarray(55,87),parent)
    let i=88
    if(body[87]===0){
      assert(!job||job.tokens.length===120)
      const size=body.readUInt32LE(i)
      const raw=body.subarray(i+4,i+4+size)
      const ref=answers.find(a=>a.case===cases[calls])
      assert.equal(ref.model,model)
      const input=Buffer.concat([Buffer.of(120,ref.input.length),ids(ref.input)])
      const fee=100000+80000*ref.input.length+110000*120
      checkTx(raw,3,fee)
      assert.deepEqual(raw.subarray(115,147),hex(model))
      assert.deepEqual(raw.subarray(147,163),le(0,16))
      assert.equal(raw.readUInt32LE(163),raw.length-167-3310)
      assert.deepEqual(raw.subarray(167,-3310),Buffer.concat([Buffer.from('ARQ_QWEN_OPEN_1'),input]))
      job={input,hash:sha(raw),tokens:[]}
      gas+=fee
      inferenceFees+=fee
      calls++
      i+=4+size
    }else{
      assert.equal(body[87],1)
      assert.deepEqual(body.subarray(i,i+32),job.hash)
      assert.equal(body[i+32],job.tokens.length)
      i+=33
    }
    assert.equal(row.job,calls-1)
    assert.equal(body[i],20)
    assert.equal(body.readUInt32LE(i+1),body.length-i-5)
    payments=body.subarray(i+5)
    job.tokens.push(...row.output)
    assert.deepEqual(job.tokens,mac[row.job].tokens.slice(0,job.tokens.length))
  }else{
    assert(['deadline','unavailable','disagreement'].includes(row.decision))
  }
  assert.equal(payments.subarray(0,21).toString(),'ARQ_TRANSFER_BATCH_V1')
  assert.equal(payments[21],3)
  let pos=22
  for(let i=0;i<3;i++){
    assert.equal(payments.readUInt32LE(pos),3473)
    const raw=payments.subarray(pos+4,pos+4+3473)
    checkTx(raw,1,7000)
    assert.deepEqual(raw.subarray(115,147),recipient)
    assert.deepEqual(raw.subarray(147,163),le(1,16))
    transfers++
    pos+=3477
  }
  assert.equal(pos,payments.length)
  const root=stateRoot()
  assert.equal(root.toString('hex'),row.root)
  checkVotes(block,body,end,gas,root)
  parent=root
}
assert.equal(offset,records.length)
assert.equal(calls,5)
assert.equal(job.tokens.length,120)
assert.equal(events.at(-1).event,'complete')
assert.equal(events.at(-1).root,parent.toString('hex'))
assert.deepEqual(events.at(-2).roots,Array(4).fill(parent.toString('hex')))
console.log('Verified staging Category 5 vote pairs:',4*(height-38),'payments:',transfers-37,
            'generated IDs:',calls*120,'terminal root:',parent.toString('hex'))
