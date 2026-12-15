// One origin, one active wallet review. Never keep signatures in browser storage.
export async function exclusive(locks,name,fn){
 if(!locks?.request)throw Error('Open the bridge in a browser with secure tab locking.')
 return locks.request(name,{ifAvailable:true},lock=>{
  if(!lock)throw Error('Another tab is reviewing this wallet. Continue there.')
  return fn()
 })
}
export function expiredUnused(j,head,observed,nonce,busy){
 return j.out===true&&Number.isSafeInteger(j.end)&&j.end>79125&&
   Number.isSafeInteger(head)&&head>=j.end&&observed>=BigInt(j.end)&&
   busy===false&&typeof j.nonce==='string'&&nonce.toString()===j.nonce
}
