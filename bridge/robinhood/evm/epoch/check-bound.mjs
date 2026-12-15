// Read-only audit of the archived handover. No key, wallet or submission method.
import {readFileSync as read} from 'node:fs'
import assert from 'node:assert/strict'
import {ethers as e} from 'ethers'
import {mainnetBoundary,deployment} from './mainnet-binding.mjs'
import {guardianCall} from './boundary.mjs'
import {checkReceipt} from './review-opening.mjs'

const [last,first]=process.argv.slice(2)
assert(last&&first,'Pass the uncompressed ARQ certificates for heights 79124 and 79125')
const {boundary,request,digest}=mainnetBoundary(read(last),read(first))
const {guardian,verifier,box}=deployment
const hash='0x3287a91d804cf1b218880765e023a5ba3209f7d803f08e8998c0df9f288c9bd3'
const provider=new e.JsonRpcProvider('https://rpc.mainnet.chain.robinhood.com',4663,
 {staticNetwork:true,cacheTimeout:-1,batchMaxCount:1})
try{
 assert.equal(BigInt(await provider.send('eth_chainId',[])),4663n)
 const [create,created,transaction,receipt,head]=await Promise.all([
  provider.getTransaction(deployment.tx),provider.getTransactionReceipt(deployment.tx),
  provider.getTransaction(hash),provider.getTransactionReceipt(hash),provider.getBlock('latest')])
 assert(create&&created&&transaction&&receipt&&head)
 assert.equal(created.status,1)
 assert.equal(create.from,guardian)
 assert.equal(created.contractAddress,box)
 assert.equal(e.keccak256(create.data),deployment.init)
 assert.equal(created.blockHash,(await provider.getBlock(created.blockNumber)).hash)
 assert(head.number-receipt.blockNumber>=10&&created.blockNumber<receipt.blockNumber)
 const coder=e.AbiCoder.defaultAbiCoder()
 const [members,commitment,start,guard,cap,single,daily]=coder.decode(
  ['address[12]','bytes32','uint64','address','uint192','uint192','uint192'],e.dataSlice(create.data,e.dataLength(create.data)-18*32))
 const unit=10n**18n
 assert.deepEqual([commitment,start,guard,cap,single,daily],[request.value.roster,0n,guardian,10n*unit,unit,2n*unit])
 const abi=new e.Interface(['function bind(bytes32,bytes32,uint64,bytes32,bytes)'])
 const proof=abi.decodeFunctionData('bind',transaction.data)[4]
 assert.equal(e.dataLength(proof),8*65)
 const signatures=Array.from({length:8},(_,i)=>e.dataSlice(proof,65*i,65*(i+1)))
 const expected=guardianCall(boundary,Array.from(members),signatures)
 const canonical=(await provider.getBlock(receipt.blockNumber)).hash
 checkReceipt({transaction,receipt,canonical,expected,request})
 const v=new e.Contract(verifier,['function member(address) view returns(bool)',
  'function epoch() view returns(bytes32)','function first() view returns(uint64)','function escrow() view returns(address)'],provider)
 const b=new e.Contract(box,['function paused() view returns(bool)','function generation() view returns(uint64)',
  'function reserve() view returns(uint256)','function verifier() view returns(address)'],provider)
 const at={blockTag:head.number}
 assert.equal(await v.first(at),BigInt(request.value.first))
 assert.equal(await v.epoch(at),request.value.epoch)
 assert.equal(await v.escrow(at),box)
 assert.equal(await b.verifier(at),verifier)
 for(const member of members)assert.equal(await v.member(member,at),true)
 const [paused,generation,reserve]=await Promise.all([b.paused(at),b.generation(at),b.reserve(at)])
 assert.equal((await provider.getBlock(head.number)).hash,head.hash)
 console.log(JSON.stringify({hash,height:receipt.blockNumber,first:request.value.first,epoch:request.value.epoch,
  verifiedApprovals:signatures.length,verifiedMembers:members.length,digest,chargedWei:String(receipt.fee),
  signedMaximumWei:String(transaction.gasLimit*(transaction.maxFeePerGas??transaction.gasPrice)),
  checkedAt:head.number,paused,generation:String(generation),reserveWei:String(reserve)},null,2))
}finally{provider.destroy()}
