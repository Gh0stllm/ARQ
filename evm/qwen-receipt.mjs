// Browser verifier. AI keys come from the exported receipt. Only a separately
// verified Category 5 quorum can bind that receipt to an ARQ mainnet block.
import { ml_dsa87 as ml } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_shake_256s as slh } from '@noble/post-quantum/slh-dsa.js'
import { sha3_256 } from '@noble/hashes/sha3.js'
import { concatBytes as concat, bytesToHex as hex, hexToBytes, utf8ToBytes as utf8 } from '@noble/hashes/utils.js'

const CHAIN='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
const ROSTER='f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a'
const TUNED='b8d5af9b02158c6ac88eb414523d054f6d0a7fa7288c5731a44406f359a1e7ea'
const MODEL='b139949c5bd74937ad8ed8c8cf3d9ffb1e99c866c823204dc42c0d91fa181897'
const RUNTIME='9dfd06783e12d2d03db426fa77497f380acea847b8b3ce1c24b9d6b11b401e9b'
const CAT=utf8('ARQ_CAT5_BLOCK_V1'), AI=utf8('ARQ_QWEN_STAGE_V1')
const digest=(tag,...bytes)=>sha3_256(concat(utf8(tag),...bytes))
const assert=(ok,why)=>{if(!ok) throw Error(why)}
function id(s){
  assert(typeof s==='string' && /^[0-9a-f]{64}$/.test(s),'Expected a 32-byte digest')
  return hexToBytes(s)
}
function u32(n){
  assert(Number.isInteger(n) && n>=0 && n<=0xffffffff,'Invalid integer')
  const a=new Uint8Array(4)
  new DataView(a.buffer).setUint32(0,n,true)
  return a
}
function unpack(s,size){
  assert(typeof s==='string' && s.length===4*Math.ceil(size/3),'Unexpected data size')
  const buf=Uint8Array.from(atob(s),c=>c.charCodeAt(0))
  assert(buf.length===size,'Truncated data')
  return buf
}
// Python json.dumps(sort_keys=True, separators=(',',':'), ensure_ascii=True).
// Receipt schema has only ASCII keys and integer numeric fields.
function canonical(x,depth=0){
  assert(depth<=20,'Invalid receipt structure')
  if (Array.isArray(x)) return '['+x.map(v=>canonical(v,depth+1)).join(',')+']'
  if (x && typeof x==='object') return '{'+Object.keys(x).sort().map(k=>{
    assert(/^[a-zA-Z0-9_]+$/.test(k),'Unknown field name')
    return JSON.stringify(k)+':'+canonical(x[k],depth+1)
  }).join(',')+'}'
  assert(x===null || ['boolean','string'].includes(typeof x) || Number.isSafeInteger(x),'Invalid receipt value')
  return JSON.stringify(x).replace(/[\u007f-\uffff]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
}
function verifyPair(key,msg,sig,context){
  assert(key.length===2656 && sig.length===34419,'Unexpected signature size')
  assert(ml.verify(sig.subarray(0,4627),msg,key.subarray(0,2592),{context}),'ML-DSA-87 signature failed')
  assert(slh.verify(sig.subarray(4627),msg,key.subarray(2592),{context}),'SLH-DSA-SHAKE-256s signature failed')
}
export function verifyAnswer(record){
  const {request,result,root,certificate,keys}=record
  id(root)
  assert([MODEL,TUNED].includes(request?.model_sha256) && request.runtime_sha256===RUNTIME,'Unrecognized Qwen build')
  assert(typeof result?.text==='string' && Number.isSafeInteger(result.tokens) && result.tokens>=0,'Invalid answer')
  const data=unpack(certificate,137740)
  assert(hex(digest('ARQ_QWEN_CERT_V1',data))===root,'Different receipt digest')
  const req=hex(digest('ARQ_QWEN_REQUEST_V1',utf8(canonical(request))))
  assert(req===hex(data.subarray(0,32)) && (!request.anchor ||
    (req===record.requestHash && canonical(request.anchor)===canonical(record.anchor))),'Request mismatch')
  assert(hex(digest('ARQ_QWEN_ANSWER_V1',utf8(canonical(result))))===hex(data.subarray(32,64)),'Answer mismatch')
  assert(Array.isArray(keys) && keys.length===4,'Four AI keys required')
  const pks=keys.map(k=>unpack(k,2656))
  for(const [a,b] of [[0,2592],[2592,2656]]) {
    assert(new Set(pks.map(k=>hex(k.subarray(a,b)))).size===4,'Duplicate AI key')
  }
  const roster=digest('ARQ_QWEN_ROSTER_V1',...pks)
  for(let i=0;i<4;i++){
    const start=64+i*34419
    verifyPair(pks[i],concat(AI,roster,data.subarray(0,64),Uint8Array.of(i)),
               data.subarray(start,start+34419),AI)
  }
  return {root,roster:hex(roster),tokens:result.tokens}
}

export function inclusion(root,proof){
  const {count,index,siblings}=proof
  assert(Number.isInteger(count) && count>=1 && count<=10000 && Number.isInteger(index)
         && index>=0 && index<count,'Invalid batch position')
  assert(Array.isArray(siblings) && siblings.length===Math.ceil(Math.log2(count)),'Invalid path length')
  const prefix='ARQ_QWEN_ANCHOR_V1'
  let h=digest(prefix+'L',u32(index),id(root)), n=count, i=index
  for (const sibling of siblings) {
    const other=id(sibling)
    if((i^1)>=n) assert(sibling===hex(h),'Malformed odd branch')
    h=i%2 ? digest(prefix+'N',other,h) : digest(prefix+'N',h,other)
    i=Math.floor(i/2)
    n=Math.ceil(n/2)
  }
  return hex(concat(utf8('ARQQ1'),u32(count),digest(prefix+'R',u32(count),h)))
}

// Verify the pinned roster and quorum statements, including chain, roster,
// height, body hash, round, parent, result, gas and success. Each signer
// must attest exactly the same statement apart from its own seat byte.
export function verifyBlock(archive,height,keys){
  assert(Number.isSafeInteger(height) && height>=4,'Invalid block height')
  assert(keys.length===10624 && hex(digest('ARQ_CAT5_ROSTER_V1',id(CHAIN),keys))===ROSTER,'Wrong validator keys')
  assert(archive.length>=39 && archive.length<=240000,'Invalid certificate size')
  const v=new DataView(archive.buffer,archive.byteOffset,archive.byteLength)
  assert(hex(archive.subarray(0,19))===hex(utf8('ARQ_LOCAL_COMMIT_V2')) &&
         v.getBigUint64(19,true)===BigInt(height),'Wrong block')
  const size=v.getUint32(35,true)
  assert(size>0 && size<=60000,'Unsupported block format')
  const body=archive.subarray(39,39+size), bodyHash=sha3_256(body)
  let p=39+size
  const legacy=archive[p++]
  assert(legacy===3||legacy===4,'Missing precommits')
  p+=legacy*3312
  const votes=archive[p++]
  assert((votes===3||votes===4) && p+votes*34622===archive.length,'Invalid validator quorum')
  const seen=new Set()
  let signed
  for(let i=0;i<votes;i++,p+=34622){
    const msg=archive.subarray(p,p+203), seat=msg[202]
    const statement=hex(msg.subarray(0,202))
    assert(seat<4 && !seen.has(seat) && (!signed||statement===signed),'Inconsistent votes')
    assert(hex(msg.subarray(0,97))===hex(concat(CAT,id(CHAIN),id(ROSTER),archive.subarray(19,35))) &&
           hex(msg.subarray(129,161))===hex(bodyHash) && msg[201]===1,'Wrong signed block or payload')
    verifyPair(keys.subarray(seat*2656,(seat+1)*2656),msg,archive.subarray(p+203,p+34622),CAT)
    seen.add(seat)
    signed=statement
  }
  return {body,votes,height,digest:hex(bodyHash)}
}
export function verifyAnchor(record,proof,archive,keys){
  const expected=inclusion(record.root,proof)
  const {body,votes,height,digest}=verifyBlock(archive,proof.height,keys)
  assert(hex(body.subarray(0,14))===hex(utf8('ARQ_QWEN_PAY_1')) &&
         hex(body.subarray(14,55))===expected &&
         hex(body.subarray(55,76))===hex(utf8('ARQ_TRANSFER_BATCH_V1')) &&
         body[76]>=1 && body[76]<=3,'Receipt missing from the signed payment block')
  return {votes,height,digest,commitment:expected.slice(18)}
}
