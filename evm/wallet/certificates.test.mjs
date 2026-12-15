import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {certify,verifiedPayment} from './certificates.mjs'
// Use unmodified public /v1/finality/<tx>/{receipt.json,certificate.bin} pairs.
const dir=process.argv[2]
for(const [f,amount] of [['credit','1000000000'],['burn','999857051'],['batch','1']]){
 const meta=JSON.parse(readFileSync(dir+'/'+f+'.receipt.json'))
 const tx=meta.tx||meta.transactions[0].tx
 const data=new Uint8Array(readFileSync(dir+'/'+f+'.certificate.bin'))
 const got=verifiedPayment(tx,meta,data)
 assert.equal(got.amount,amount)
 assert.equal(got.total,12)
 assert(got.seats.length>=8)
 assert.throws(()=>verifiedPayment('1'.repeat(64),meta,data))
 assert.throws(()=>certify(data,{...meta,root:'0'.repeat(64)}))
 assert.throws(()=>certify(data,{...meta,height:79124}))
 const p=data.length-34622*got.seats.length
 const seven=data.slice(0,p+7*34622)
 seven[p-1]=7
 assert.throws(()=>certify(seven,meta),/quorum/)
 const duplicate=data.slice()
 duplicate.copyWithin(p+34622,p,p+34622)
 assert.throws(()=>certify(duplicate,meta),/seat/)
 for(const i of [40,p+203,p+4830]){
  const altered=data.slice();altered[i]^=1
  assert.throws(()=>certify(altered,meta))
 }
 console.log(f,meta.height,got.seats.length,'passed, seven seats, duplicate, wrong root, epoch, id, altered body and both signatures rejected')
}
