import assert from 'node:assert/strict'
import {ethers as e} from 'ethers'
import {box,guardian,epoch,token,unit,verifier} from './production.mjs'
const events=new e.Interface(['function setPaused(bool)','event Status(bool paused,uint64 generation)'])
export function checkOpening(tx,receipt,block){
 assert(tx.chainId===4663n&&tx.from===guardian&&tx.to===box&&tx.value===0n)
 assert.equal(tx.data,events.encodeFunctionData('setPaused',[false]))
 assert(receipt.status===1&&receipt.from===guardian&&receipt.to===box)
 assert(tx.hash===receipt.hash&&tx.blockHash===block.hash&&receipt.blockHash===block.hash&&tx.blockNumber===block.number&&receipt.blockNumber===block.number)
 const hits=receipt.logs.filter(l=>l.address===box)
 const want=events.encodeEventLog('Status',[false,2n])
 assert.equal(hits.length,1)
 assert.deepEqual(Array.from(hits[0].topics),want.topics)
 assert.equal(hits[0].data,want.data)
 return {hash:tx.hash,block:block.number,gasWei:String(receipt.gasUsed*receipt.gasPrice),
    maxWei:String(tx.gasLimit*(tx.maxFeePerGas??tx.gasPrice))}
}
export async function opening(rpc,from){
 assert.equal(BigInt(await rpc.send('eth_chainId',[])),4663n)
 const head=await rpc.getBlock('latest'),opts={blockTag:head.number}
 const access=new e.Contract(box,['function paused() view returns(bool)','function generation() view returns(uint64)','function verifier() view returns(address)','function guardian() view returns(address)','function TOKEN() view returns(address)','function previous() view returns(address)','function walletDayLimit() view returns(uint256)','function capacity() view returns(uint256)','function singleLimit() view returns(uint256)','function dayLimit() view returns(uint256)','function reserve() view returns(uint256)','function depositNonce() view returns(uint256)'],rpc)
 assert.equal(await access.verifier(opts),verifier)
 assert.equal(await access.guardian(opts),guardian)
 assert.equal(await access.TOKEN(opts),token)
 const signature=new e.Contract(verifier,['function epoch() view returns(bytes32)','function first() view returns(uint64)'],rpc)
 assert.equal(await signature.epoch(opts),epoch)
 assert.equal(await signature.first(opts),79125n)
 assert.equal(await access.capacity(opts),unit*8000000n)
 assert.equal(await access.walletDayLimit(opts),unit*100000n)
 const previous=await access.previous(opts)
 assert.equal(previous,e.getAddress('0x06749a7162b0de81ff6d28466b6f58428778a01a'))
 assert.equal(await access.singleLimit(opts),unit*10000n)
 assert.equal(await access.dayLimit(opts),100000n*unit)
 if(await access.paused(opts))return {paused:true,head:head.number,generation:String(await access.generation(opts))}
 assert.equal(await new e.Contract(previous,['function paused() view returns(bool)'],rpc).paused(opts),true)
 assert.equal(await access.generation(opts),2n)
 assert(Number.isSafeInteger(from)&&from>=138502760&&from<=head.number)
 const event=events.encodeEventLog('Status',[false,2n])
 for(let high=head.number;high>=from;high-=500){
    const logs=await rpc.getLogs({address:box,topics:event.topics,fromBlock:Math.max(from,high-499),toBlock:high})
    if(!logs.length)continue
    assert.equal(logs.length,1)
    const log=logs[0]
    const [tx,receipt,block]=await Promise.all([rpc.getTransaction(log.transactionHash),rpc.getTransactionReceipt(log.transactionHash),rpc.getBlock(log.blockNumber)])
    const checked=checkOpening(tx,receipt,block)
    assert.equal((await rpc.getBlock(head.number)).hash,head.hash)
    return {...checked,paused:false,generation:'2',confirmations:head.number-block.number+1,
       reserve:String(await access.reserve(opts)),deposits:String(await access.depositNonce(opts))}
 }
 throw Error('Missing opening event')
}
