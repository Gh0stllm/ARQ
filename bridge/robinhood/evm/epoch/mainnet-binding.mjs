// Only the fixed public ARQ release can enter a Robinhood guardian review.
import {readFileSync as read} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {ethers as e} from 'ethers'
import {bindingRequest,guardianCall} from './boundary.mjs'
import {chain} from '../../../../evm/epoch-certificate.mjs'

export const deployment=Object.freeze({
 box:e.getAddress('0x06749a7162b0de81ff6d28466b6f58428778a01a'),
 verifier:e.getAddress('0xbf4ab519b1ad966305100921c4b2fc5e72b0dae9'),
 guardian:e.getAddress('0x8d6b11cfdf079e27c17e05cb7ea81235887691c6'),
 token:e.getAddress('0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'),
 tx:'0x29cf829ae8bddb2fbad983a8fac999abfd55e47fd5f849a43b620449b8c182ab',
 init:'0xd24ba509487381cb6d8983de38fae0bcc80b5ce253f0be6126adb2d3c77cd578'
})
const source=f=>read(new URL('../../../../'+f,import.meta.url))
const pin=JSON.parse(source('ops/failover/mainnet-release.json'))
export function mainnetBoundary(lastBlock,firstBlock){
 const bundle=source('ops/failover/transition.bin')
 assert.equal(createHash('sha256').update(bundle).digest('hex'),pin.transition_sha256)
 const boundary={bundle,lastBlock,firstBlock,
  oldKeys:{legacy:source('bridge/burn-verifier/src/voting-roster.bin'),
   category:source('bin/arq-local-validator/src/mainnet/category5-roster.bin')},
  tip:{chain,height:pin.first-1,root:pin.parent},
  commit:{chain,height:pin.first,parent:pin.parent,root:pin.first_root}}
 const checked=bindingRequest(boundary)
 for(const [k,v] of Object.entries(checked.pin))assert.equal(pin[k],v,k)
 const {domain,types,value}=checked.request
 const digest=e.TypedDataEncoder.hash(domain,types,value)
 assert(pin.first===79125&&pin.status==='active'&&domain.chainId===4663&&
        domain.verifyingContract===deployment.verifier&&value.box===deployment.box)
 return {boundary,digest,request:checked.request}
}

export async function bindingQuote(provider,verified,members,signatures){
 const {box,guardian,verifier,token}=deployment
 assert.equal(BigInt(await provider.send('eth_chainId',[])),4663n)
 const {boundary}=verified
 const {request}=bindingRequest(boundary)
 const call=guardianCall(boundary,members,signatures)
 assert.equal(call.to,verifier)
 assert.equal(call.value,0n)
 const head=await provider.getBlock('latest'),blockTag=head.number
 const [creation,receipt]=await Promise.all([provider.getTransaction(deployment.tx),provider.getTransactionReceipt(deployment.tx)])
 assert(creation&&receipt&&creation.hash===deployment.tx&&receipt.hash===deployment.tx&&
  receipt.status===1&&creation.from===guardian&&creation.to===null&&creation.value===0n&&
  creation.chainId===4663n&&e.keccak256(creation.data)===deployment.init&&receipt.contractAddress===box&&
  blockTag-receipt.blockNumber>=10&&receipt.blockHash===(await provider.getBlock(receipt.blockNumber)).hash)
 const fields=async(addr,map)=>{
  const c=new e.Contract(addr,Object.keys(map).map(name=>'function '+name+'() view returns('+map[name][0]+')'),provider)
  for (const [name,[,expected]] of Object.entries(map))assert.equal(await c[name]({blockTag}),expected,name)
 }
 const u=10n**18n
 const v=new e.Contract(verifier,['function member(address) view returns(bool)'],provider)
 const erc=new e.Contract(token,['function balanceOf(address) view returns(uint256)'],provider)
 await Promise.all([
  fields(box,{TOKEN:['address',token],guardian:['address',guardian],verifier:['address',verifier],
   ARQ:['bytes32','0x'+chain],paused:['bool',true],generation:['uint64',1n],reserve:['uint256',0n],
   depositNonce:['uint256',0n],capacity:['uint256',10n*u],dayLimit:['uint256',2n*u],singleLimit:['uint256',u]}),
  fields(verifier,{escrow:['address',box],first:['uint64',0n],epoch:['bytes32',e.ZeroHash],
   rosterCommitment:['bytes32',request.value.roster]}),
  (async()=>{for(const addr of members)assert.equal(await v.member(addr,{blockTag}),true)})(),
  (async()=>assert.equal(await erc.balanceOf(box,{blockTag}),0n))()
 ])
 const tx={from:guardian,...call}
 assert.equal(await provider.call({...tx,blockTag}),'0x','binding simulation failed')
 const gas=await provider.estimateGas(tx),price=BigInt(await provider.send('eth_gasPrice',[]))
 const gasLimit=(gas*115n+99n)/100n
 const balance=await provider.getBalance(guardian)
 assert.equal((await provider.getBlock(blockTag)).hash,head.hash,'Robinhood reorg')
 return {blockTag,estimatedWei:String(gas*price),requestedMaxWei:String(gasLimit*price),balanceWei:String(balance),
   transaction:{...tx,chainId:e.toQuantity(4663),value:'0x0',gas:e.toQuantity(gasLimit),
      maxFeePerGas:e.toQuantity(price),maxPriorityFeePerGas:'0x0'}}
}
