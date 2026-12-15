import test from 'node:test'
import assert from 'node:assert/strict'
import {matchLogs,validateSequence} from './deposit-range.mjs'
test('resume at the last verified deposit after a missed range',()=>{
 const log={address:'0x42',topics:['0x40','0x2'],transactionHash:'0xabcdef',logIndex:'0x1'}
 validateSequence(1n,2n,[log])
 validateSequence(2n,2n,[])
 matchLogs([log],[{...log}])
 assert.throws(()=>validateSequence(0n,1n,[log]))
 assert.throws(()=>validateSequence(1n,2n,[]))
 assert.throws(()=>matchLogs([log],[{...log,removed:true}]))
 assert.throws(()=>matchLogs([log],[{...log,logIndex:'0x3'}]))
})
