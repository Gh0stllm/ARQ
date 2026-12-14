// Exercise the real preview command on private copies, never request a vote.
import {execFileSync as exec} from 'node:child_process'
import {readFileSync as read,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {verifyEpochBlock} from '../../evm/epoch-certificate.mjs'

const [db,last,next]=process.argv.slice(2)
const local=f=>fileURLToPath(new URL(f,import.meta.url))
const binary=local('../../target/release/arq-local-validator')
const tip=JSON.parse(exec(process.execPath,[local('anchor.mjs'),join(db,'snapshot'),last]))
const keys={legacy:read(local('../../bridge/burn-verifier/src/voting-roster.bin')),
  category:read(local('../../bin/arq-local-validator/src/mainnet/category5-roster.bin'))}
const n=tip.height+1
const cert=verifyEpochBlock(read(next),n,keys)
assert.equal(cert.parent,tip.root)
const temp=mkdtempSync(join(tmpdir(),'arq-candidate-'))
const f=join(temp,'body')
const fields=raw=>Object.fromEntries(String(raw).trim().split(' ').map(w=>w.split('=')))
function preview(i,parent=tip.root,height=n){
  return fields(exec(binary,['check-candidate',db,db,String(i),String(height),parent,f],{stdio:'pipe',timeout:90000}))
}
try{
  const id=createHash('sha3-256').update(cert.body).digest('hex')
  writeFileSync(f,cert.body,{mode:0o600})
  for(let i=0;i<12;i++){
    const row=preview(i)
    assert.equal(row.root,cert.root)
    assert.equal(row.tx,id)
    assert.equal(row.parent,cert.parent)
    assert.equal(Number(row.height),n)
  }
  assert.throws(()=>preview(12))
  assert.throws(()=>preview(0,'00'.repeat(32)))
  assert.throws(()=>preview(0,tip.root,n+1))
  const empty=fields(exec(binary,['preview-empty',db]))
  writeFileSync(f,Buffer.from(empty.body,'hex'))
  assert.equal(preview(11).tx,empty.tx)
  writeFileSync(f,Buffer.from(empty.body.slice(0,-2),'hex'))
  assert.throws(()=>preview(0))
  assert.equal(createHash('sha256').update(read(join(db,'snapshot'))).digest('hex'),tip.sha256)
  console.log(JSON.stringify({height:n,root:cert.root,bytes:cert.body.length,seatChecks:12,empty:true,rejections:4}))
}finally{rmSync(temp,{recursive:true,force:true})}
