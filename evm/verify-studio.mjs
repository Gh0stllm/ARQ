// Read-only staging verifier. Verify signed statements and body digests, not the decoded prose.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {keyDigests} from './epoch-certificate.mjs'
import { ml_dsa65, ml_dsa87 } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_shake_256s } from '@noble/post-quantum/slh-dsa.js'
import { sha3_256 } from '@noble/hashes/sha3.js'
import { concatBytes as join, bytesToHex as hex, hexToBytes, utf8ToBytes as text } from '@noble/hashes/utils.js'


const [model,...ids]=process.argv.slice(2)
if(!['gemma','phi'].includes(model)||!ids.length||!ids.every(id=>/^[a-f0-9]{32}$/.test(id)))throw Error('Expected gemma or phi and public run IDs in height order')
const load=path=>JSON.parse(readFileSync(new URL(path,import.meta.url)))
const spec=load('../sites/explorer/network/'+model+'.json')
const manifest=load('../ops/qwen/studio/'+model+'-keys.json')
const network=hexToBytes(spec.chain),cat=text('ARQ_CAT5_BLOCK_V1'),vote=text('ARQ_VOTE_V1')
const sha=(label,...parts)=>sha3_256(join(text(label),...parts))
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const keys={legacy:Buffer.from(manifest.legacy,'base64'),category:Buffer.from(manifest.category,'base64')}
const pin={committee:keyDigests(keys,4).committee,roster:hex(sha('ARQ_CAT5_ROSTER_V1',network,keys.category))}
check(manifest.chain===spec.chain&&manifest.roster===pin.roster,'Wrong staging roster')

function verify(b,height,expectedParent){
  const count=4,minimum=4
  check(b instanceof Uint8Array&&b.length>=41&&b.length<=200041+count*(3312+34622),'Invalid archive length')
  const view=new DataView(b.buffer,b.byteOffset,b.byteLength)
  check(hex(b.subarray(0,19))===hex(text('ARQ_LOCAL_COMMIT_V2')) &&
        view.getBigUint64(19,true)===BigInt(height),'Wrong archive header')
  const n=view.getUint32(35,true),body=b.subarray(39,39+n)
  check(n>0 && n<=48000 && body.length===n,'Invalid body length')
  const legacy=b[39+n],start=40+n+legacy*3312, strong=b[start]
  check(legacy>=minimum&&legacy<=count&&strong>=minimum&&strong<=count&&
        start+1+strong*34622===b.length,'Wrong quorum or framing')
  const msg=b.subarray(start+1,start+203)
  const parent=hex(msg.subarray(97,129)),root=hex(msg.subarray(161,193))
  check(hex(msg.subarray(0,97))===hex(join(cat,network,hexToBytes(pin.roster),b.subarray(19,35))) &&
        hex(msg.subarray(129,161))===hex(sha3_256(body)) && msg[201]===1,'Wrong statement')
  check(parent===expectedParent,'Wrong parent')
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

async function get(path){
  const r=await fetch('https://'+model+'.arq.fyi/public/'+path,{redirect:'error',signal:AbortSignal.timeout(16000)})
  if(!r.ok)throw Error('HTTP '+r.status)
  return r
}
let prior,number,verified=0
for(const id of ids){
  const run=await (await get('run/'+id)).json()
  check(run.state==='done'&&run.model===model&&run.id===id&&run.chain===spec.chain&&run.sha===spec.sha256&&
    run.blocks.length===6,'Wrong staging request')
  if(number===undefined){
    number=run.blocks[0].height
    prior=number===145?spec.final_root:run.parent
  }
  check(run.parent===prior,'Wrong starting root')
  for(const [i,row] of run.blocks.entries()){
    check(row.height===number&&row.votes===4,'Wrong height or count')
    const b=Buffer.from(await (await get('certificate/'+number)).arrayBuffer())
    check(createHash('sha256').update(b).digest('hex')===row.certificate,'Bad certificate hash')
    const {root,body}=verify(b,number,prior)
    check(root===row.root&&hex(sha3_256(body))===row.tx,'Wrong root or tx')
    const tag=text('ARQ_QWEN_STEP_1')
    check(hex(body.subarray(0,tag.length+32))===hex(join(tag,network))&&body.readBigUInt64LE(tag.length+32)===BigInt(number)&&
        hex(body.subarray(tag.length+40,tag.length+72))===prior,'Wrong step')
    const op=body.subarray(tag.length+72)
    if(i===0){
      const size=op.readUInt32LE(1)
      check(op[0]===0&&hex(sha3_256(op.subarray(5,5+size)))===run.request&&op[5+size]===20,'Wrong open')
    }else check(op[0]===1&&hex(op.subarray(1,33))===run.request&&op[33]===i*20&&op[34]===20,'Wrong continuation')
    prior=root;number++;verified+=4
    await sleep(425)
  }
  console.log(model,id,'through',number-1,'verified votes',verified,prior)
}
