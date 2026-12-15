// Publish only the public settlement event. Keep the process umask restrictive
// for the signed transaction journal, credentials and all other files.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {openSync,writeFileSync,fchmodSync,fsyncSync,closeSync,renameSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'

export function publishReceipt(dir,id,receipt,escrow){
 assert(/^[0-9a-f]{64}$/.test(id)&&typeof id==='string'&&receipt.burn===id)
 assert.deepEqual(Object.keys(receipt).sort(),['block','burn','escrow','hash','recipient','units'])
 assert(typeof receipt.escrow==='string'&&receipt.escrow===escrow&&/^0x[0-9a-f]{40}$/i.test(escrow))
 assert(typeof receipt.recipient==='string'&&/^0x[0-9a-f]{40}$/i.test(receipt.recipient))
 assert(typeof receipt.hash==='string'&&/^0x[0-9a-f]{64}$/i.test(receipt.hash))
 assert(typeof receipt.units==='string'&&/^[1-9][0-9]{0,13}$/.test(receipt.units)&&BigInt(receipt.units)<= (escrow.toLowerCase()==='0x832702ba2a6f584dd1fbb8c6659b766fb192a348'?10000000000000n:1000000000n))
 assert(Number.isSafeInteger(receipt.block)&&receipt.block>0)
 const path=join(dir,id+'.json'),tmp=path+'.'+randomUUID()+'.tmp'
 const fd=openSync(tmp,'wx',0o600)
 try{
  try{
   writeFileSync(fd,JSON.stringify(receipt))
   fchmodSync(fd,0o644)
   fsyncSync(fd)
  }finally{closeSync(fd)}
  renameSync(tmp,path)
 }catch(err){try{unlinkSync(tmp)}catch{}throw err}
 const folder=openSync(dir,'r')
 try{fsyncSync(folder)}finally{closeSync(folder)}
}
