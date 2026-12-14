// Offline burn checks plus read-only Robinhood receipts for the original reserve.
import {createHash} from 'node:crypto'
import {readFileSync as read} from 'node:fs'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {verifyEpochBlock,chain} from '../../evm/epoch-certificate.mjs'
const {ethers:e}=createRequire(new URL('../../bridge/robinhood/package.json',import.meta.url))('ethers')
const box='0xda369b5a2109441e9d74d9e909c65d0a661ee609'
const token='0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'
const keys={
  legacy:read(new URL('../../bridge/burn-verifier/src/voting-roster.bin',import.meta.url)),
  category:read(new URL('../../bin/arq-local-validator/src/mainnet/category5-roster.bin',import.meta.url))
}
const events=new e.Interface([
 'event Advanced(bytes32 indexed burnId,address indexed recipient,uint128 units)',
 'event Transfer(address indexed from,address indexed to,uint256 amount)'
])
function one(logs,contract,name){
 const matches=logs.filter(l=>!l.removed&&l.address.toLowerCase()===contract&&l.topics[0]===events.getEvent(name).topicHash)
 assert.equal(matches.length,1,'missing or duplicate event')
 return events.parseLog(matches[0]).args
}
function burn(directory,{tx,height,recipient,units,hash}){
 assert(Number.isSafeInteger(height)&&height>0&&/^[0-9a-f]{64}$/.test(tx)&&e.isHexString(hash,32))
 const {body:b}=verifyEpochBlock(read(join(directory,height+'.cert')),height,keys)
 assert.equal(createHash('sha3-256').update(b).digest('hex'),tx)
 assert(b.length===3481&&b.readUInt16LE(0)===1&&b.subarray(2,34).toString('hex')===chain&&b[114]===10&&b[171]===1)
 assert.equal(e.hexlify(b.subarray(115,135)),box)
 const dest=e.getAddress(e.hexlify(b.subarray(135,155)))
 assert.equal(dest,e.getAddress(recipient))
 assert(dest!==e.ZeroAddress&&dest.toLowerCase()!==box)
 if(b.subarray(34,46).equals(Buffer.from('ARQ-EVM-0001')))assert(b.subarray(46,66).equals(b.subarray(135,155)))
 const n=b.readBigUInt64LE(155)+(b.readBigUInt64LE(163)<<64n)
 assert(n>0n&&String(n)===units)
 return {burnId:'0x'+tx,hash:hash.toLowerCase(),dest,n}
}
const directory=process.argv[2]
const jobs=JSON.parse(read(join(directory,'queue.json'))).map(row=>burn(directory,row))
assert.equal(new Set(jobs.map(j=>j.burnId)).size,jobs.length)
assert.equal(new Set(jobs.map(j=>j.hash)).size,jobs.length)
const rpc=new e.JsonRpcProvider('https://rpc.mainnet.chain.robinhood.com',4663,
   {staticNetwork:true,cacheTimeout:-1,batchMaxCount:1})
try{
 assert.equal(BigInt(await rpc.send('eth_chainId',[])),4663n)
 const blockTag=await rpc.getBlockNumber()
 const head=await rpc.getBlock(blockTag)
 const c=new e.Contract(box,['function outstanding() view returns(uint256)',
    'function advances(bytes32) view returns(address recipient,uint128 units)',
    'function consumed(bytes32) view returns(bool)'],rpc)
 let open=0n,paid=0n
 for(const {burnId,hash,dest,n} of jobs){
   const [receipt,advance,consumed]=await Promise.all([
     rpc.getTransactionReceipt(hash),c.advances(burnId,{blockTag}),c.consumed(burnId,{blockTag})])
   assert(receipt&&receipt.hash===hash&&receipt.status===1&&receipt.to.toLowerCase()===box)
   assert(receipt.blockNumber<=blockTag&&receipt.blockHash===(await rpc.getBlock(receipt.blockNumber)).hash)
   const a=one(receipt.logs,box,'Advanced'),t=one(receipt.logs,token,'Transfer')
   assert(a.burnId===burnId&&a.recipient===dest&&a.units===n,'different advance')
   assert(t.from.toLowerCase()===box&&t.to===dest&&t.amount===n*1000000000n,'different payment')
   if(consumed)assert(advance.units===0n&&advance.recipient===e.ZeroAddress)
   else{
     assert(advance.units===n&&advance.recipient===dest,'different unresolved advance')
     open+=n
   }
   paid+=n
 }
 assert.equal(open*1000000000n,await c.outstanding({blockTag}),'unmatched advance')
 assert(head?.hash&&head.hash===(await rpc.getBlock(blockTag))?.hash)
 console.log(JSON.stringify({blockTag,checked:jobs.length,paid:e.formatUnits(paid,9),unresolved:e.formatUnits(open,9)}))
}finally{rpc.destroy()}
