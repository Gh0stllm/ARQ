import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,statSync,readFileSync,readdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {publishReceipt} from './public-receipt.mjs'
test('receipt is readable under service umask, journal stays private',()=>{
 const dir=mkdtempSync(join(tmpdir(),'arq-receipt-')),mask=process.umask(0o077)
 const burn='ab'.repeat(32),escrow='0x'+'11'.repeat(20)
 const r={burn,escrow,block:1,hash:'0x'+'ef'.repeat(32),recipient:'0x'+'22'.repeat(20),units:'999857051'}
 const path=join(dir,burn+'.json')
 try{
  writeFileSync(path,'{}')
  for(const change of [{signature:'private'},{burn:'../x'},{units:'1000000001'},{escrow:r.recipient},{block:0},{hash:'bad'}])
   assert.throws(()=>publishReceipt(dir,burn,{...r,...change},escrow))
  assert.equal(statSync(path).mode&0o777,0o600)
  publishReceipt(dir,burn,r,escrow)
  assert.deepEqual(readdirSync(dir),[burn+'.json'])
  assert.deepEqual(JSON.parse(readFileSync(path)),r)
  assert.equal(statSync(path).mode&0o777,0o644)
  const journal=join(dir,'private')
  writeFileSync(journal,'')
  assert.equal(statSync(journal).mode&0o777,0o600)
 }finally{process.umask(mask);rmSync(dir,{recursive:true})}
})
