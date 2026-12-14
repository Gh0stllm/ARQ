// Offline and browser verification. Pins must ship with the trusted release.
// Never load the activation height or key digests from the certificate endpoint.
import { ml_dsa65, ml_dsa87 } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_shake_256s } from '@noble/post-quantum/slh-dsa.js'
import { sha3_256 } from '@noble/hashes/sha3.js'
import { concatBytes as join, bytesToHex as hex, hexToBytes, utf8ToBytes as text } from '@noble/hashes/utils.js'

export const chain='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
export const original=Object.freeze({
  committee:'7baf5dd8f4a7b9cd8489f1d157a13a0589343a01cb5b0adf84208a219de8c19f',
  roster:'f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a'
})
const cat=text('ARQ_CAT5_BLOCK_V1'), vote=text('ARQ_VOTE_V1'), network=hexToBytes(chain)
const check=(ok,msg)=>{if(!ok) throw Error(msg)}
const sha=(label,...parts)=>sha3_256(join(text(label),...parts))
const digest=s=>typeof s==='string' && /^[a-f0-9]{64}$/.test(s)
const one=Uint8Array.of(1,0,0,0,0,0,0,0)
export function keyDigests(keys,count){
  check([4,12].includes(count),'Invalid seat count')
  for(const [name,width] of [['legacy',1953],['category',2656]]){
    const a=keys[name]
    check(a instanceof Uint8Array && a.length===count*width,'Wrong public key file size')
    for(const [start,end] of name==='legacy'?[[1,width]]:[[0,2592],[2592,2656]]){
      const distinct=new Set()
      for(let i=0;i<count;i++){
        if(name==='legacy') check(a[i*width]===1,'Unexpected policy')
        const key=a.subarray(i*width+start,i*width+end)
        check(key.some(Boolean),'Empty key')
        distinct.add(hex(key))
      }
      check(distinct.size===count,'Repeated key')
    }
  }
  const member=Array.from({length:count},(_,i)=>join(keys.legacy.subarray(i*1953,(i+1)*1953),one))
  return {committee:hex(sha('ARQ_COMMITTEE_V1',...member)),
          roster:hex(sha('ARQ_CAT5_ROSTER_V1',network,keys.category))}
}

export function verifyEpochBlock(b,height,keys,activation=null){
  check(Number.isSafeInteger(height)&&height>=4,'Invalid height')
  if(activation!==null){
    check(Number.isSafeInteger(activation.first)&&activation.first>4&&
          digest(activation.parent)&&digest(activation.committee)&&digest(activation.roster)&&
          activation.committee!==original.committee&&activation.roster!==original.roster,'Invalid activation')
  }
  const next=activation!==null&&height>=activation.first
  const count=next?12:4, minimum=next?8:3
  const pin=next?activation:original
  const actual=keyDigests(keys,count)
  check(actual.committee===pin.committee && actual.roster===pin.roster,'Wrong key epoch')
  check(b instanceof Uint8Array&&b.length>=41&&b.length<=36000041+count*(3312+34622),'Invalid archive length')
  const view=new DataView(b.buffer,b.byteOffset,b.byteLength)
  check(hex(b.subarray(0,19))===hex(text('ARQ_LOCAL_COMMIT_V2')) &&
        view.getBigUint64(19,true)===BigInt(height),'Wrong archive header')
  const n=view.getUint32(35,true),body=b.subarray(39,39+n)
  check(n>0 && n<=36000000 && body.length===n,'Invalid body length')
  const legacy=b[39+n],start=40+n+legacy*3312, strong=b[start]
  check(legacy>=minimum&&legacy<=count&&strong>=minimum&&strong<=count&&
        start+1+strong*34622===b.length,'Wrong quorum or framing')
  const msg=b.subarray(start+1,start+203)
  const parent=hex(msg.subarray(97,129)),root=hex(msg.subarray(161,193))
  check(hex(msg.subarray(0,97))===hex(join(cat,network,hexToBytes(pin.roster),b.subarray(19,35))) &&
        hex(msg.subarray(129,161))===hex(sha3_256(body)) && msg[201]===1,'Wrong statement')
  if(next&&height===activation.first) check(parent===activation.parent,'Wrong activation parent')
  const set=hexToBytes(pin.committee)
  const block=sha('ARQ_LOCAL_BLOCK_V1',set,msg.subarray(97,193))
  const seen=new Set()
  for(let p=40+n;p<start;p+=3312){
    const i=view.getUint16(p,true)
    check(i<count&&!seen.has(i)&&b[p+2]===1,'Invalid precommit seat or scheme')
    seen.add(i)
    const payload=join(vote,network,set,b.subarray(19,35),Uint8Array.of(2,i,0,1),block)
    check(ml_dsa65.verify(b.subarray(p+3,p+3312),payload,keys.legacy.subarray(i*1953+1,(i+1)*1953),
                         {context:vote}),'Invalid ML-DSA-65 precommit')
  }
  seen.clear()
  for(let p=start+1;p<b.length;p+=34622){
    const i=b[p+202],payload=b.subarray(p,p+203)
    check(i<count&&!seen.has(i)&&hex(b.subarray(p,p+202))===hex(msg),'Invalid Category 5 seat or statement')
    seen.add(i)
    const key=keys.category.subarray(i*2656,(i+1)*2656)
    check(ml_dsa87.verify(b.subarray(p+203,p+4830),payload,key.subarray(0,2592),{context:cat}),'Invalid ML-DSA-87 vote')
    check(slh_dsa_shake_256s.verify(b.subarray(p+4830,p+34622),payload,key.subarray(2592),{context:cat}),'Invalid SLH-DSA vote')
  }
  return {height,parent,root,legacy,strong,body}
}
