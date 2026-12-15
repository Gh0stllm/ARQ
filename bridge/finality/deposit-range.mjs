import assert from 'node:assert/strict'
export function matchLogs(logs,other){
 const key=l=>[l.blockHash,l.transactionHash,l.logIndex,l.topics,l.data,l.address.toLowerCase()]
 for(const log of [...logs,...other])assert(!log.removed,'removed event')
 assert.deepEqual(logs.map(key),other.map(key),'deposit logs disagree')
}
export function validateSequence(last,now,logs){
 assert(last>=0n&&now>=last&&now-last===BigInt(logs.length),'incomplete deposit sequence')
 logs.forEach((l,i)=>assert.equal(BigInt(l.topics[1]),last+1n+BigInt(i),'nonce gap'))
}
