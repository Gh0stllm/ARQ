import {network,roster} from './network/roster.mjs'

// Join by the exact archive as well as the height. Different observers can
// hold different valid certificates for a single block.
export function reconcile(block,feed){
  const r=roster(block)
  if(!r)return null
  const certificate=r.seats
  const base={certificate,count:r.count,voted:certificate,observed:false}
  if(r.count!==12||feed?.chain!==network||!Array.isArray(feed.blocks)||feed.blocks.length>32)return base
  const matches=feed.blocks.filter(x=>x?.height===block.height)
  if(matches.length!==1)return base
  const x=matches[0]
  if(x.root!==block.root||!/^([0-9a-f]{64})$/.test(x.archive_sha256)||x.archive_sha256!==block.archive_sha256||
     !Array.isArray(x.certificate)||certificate.length!==x.certificate.length||
     !certificate.every((n,i)=>n===x.certificate[i])||!Array.isArray(x.voted)||
     x.voted.length>12||!x.voted.every((n,i)=>Number.isInteger(n)&&n>=0&&n<12&&(!i||n>x.voted[i-1]))||
     !certificate.every(n=>x.voted.includes(n)))return base
  return {...base,voted:x.voted,observed:true}
}

export function state(result,i){
  if(result?.certificate.includes(i))return 'included'
  if(result?.voted.includes(i))return 'voted'
  return 'unknown'
}
export function proofURL(height,seat,status){
  if(status==='included')return '/v1/blocks/'+height+'/finality/'+seat+'.vote'
  if(status==='voted')return '/v1/participation/'+height+'/'+seat+'.vote'
  return null
}
