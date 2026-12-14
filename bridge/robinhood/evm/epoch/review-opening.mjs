// Read-only checks for a mined guardian binding. The returned call is unsigned.
import assert from 'node:assert/strict'
import {ethers as e} from 'ethers'
import {bindingRequest,guardianCall} from './boundary.mjs'

const box=e.getAddress('0x06749a7162b0de81ff6d28466b6f58428778a01a')
const verifier=e.getAddress('0xbf4ab519b1ad966305100921c4b2fc5e72b0dae9')
const guardian=e.getAddress('0x8d6b11cfdf079e27c17e05cb7ea81235887691c6')
const token=e.getAddress('0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559')
const bound=new e.Interface(['event Bound(uint64 first,bytes32 parent,bytes32 epoch)'])
const access=new e.Interface(['function setPaused(bool)'])
const unit=10n**18n

export function checkReceipt({transaction:t,receipt:r,canonical,expected,request}){
  assert(t && r && t.chainId===4663n && t.value===0n && r.status===1,'failed transaction')
  assert(e.getAddress(t.from)===guardian && e.getAddress(r.from)===guardian,'wrong guardian')
  assert(e.getAddress(t.to)===verifier && e.getAddress(r.to)===verifier && t.data===expected.data,'wrong call')
  assert(e.isHexString(t.hash,32) && r.hash===t.hash && e.isHexString(canonical,32) &&
    t.blockHash===canonical && r.blockHash===canonical && t.blockNumber===r.blockNumber,'noncanonical binding')
  const logs=r.logs.filter(l=>e.getAddress(l.address)===verifier)
  assert.equal(logs.length,1,'missing or repeated binding')
  const {first,parent,epoch}=request.value
  const log=bound.encodeEventLog('Bound',[first,parent,epoch])
  assert.deepEqual(Array.from(logs[0].topics),log.topics)
  assert.equal(logs[0].data,log.data)
}

export function checkEscrow(asset,proof,balance,request){
  const {first,epoch,roster}=request.value
  assert.deepEqual(asset,{TOKEN:token,guardian,verifier,paused:true,generation:1n,
    capacity:10n*unit,singleLimit:unit,dayLimit:2n*unit,depositNonce:0n,reserve:0n})
  assert.deepEqual(proof,{escrow:box,first:BigInt(first),epoch,rosterCommitment:roster})
  assert.equal(balance,0n,'unexpected escrow balance')
}

export async function reviewOpening(provider,boundary,seats,signatures,hash){
  assert.equal(BigInt(await provider.send('eth_chainId',[])),4663n)
  const {request}=bindingRequest(boundary)
  const expected=guardianCall(boundary,seats,signatures)
  assert(e.isHexString(hash,32))
  const [transaction,receipt,head]=await Promise.all([
    provider.getTransaction(hash),provider.getTransactionReceipt(hash),provider.getBlock('latest')])
  assert(receipt && receipt.hash===hash && head.number-receipt.blockNumber+1>=10,'wait for confirmations')
  const canonical=(await provider.getBlock(receipt.blockNumber))?.hash
  checkReceipt({transaction,receipt,canonical,expected,request})
  const blockTag=head.number
  async function read(addr,fields){
    const keys=Object.keys(fields)
    const c=new e.Contract(addr,keys.map(k=>'function '+k+'() view returns('+fields[k]+')'),provider)
    return Object.fromEntries(await Promise.all(keys.map(async k=>[k,await c[k]({blockTag})])))
  }
  const members=new e.Contract(verifier,['function member(address) view returns(bool)'],provider)
  const erc=new e.Contract(token,['function balanceOf(address) view returns(uint256)'],provider)
  const [asset,proof,balance,known]=await Promise.all([
    read(box,{TOKEN:'address',guardian:'address',verifier:'address',paused:'bool',generation:'uint64',
      capacity:'uint256',singleLimit:'uint256',dayLimit:'uint256',depositNonce:'uint256',reserve:'uint256'}),
    read(verifier,{escrow:'address',first:'uint64',epoch:'bytes32',rosterCommitment:'bytes32'}),
    erc.balanceOf(box,{blockTag}),Promise.all(seats.map(i=>members.member(i,{blockTag})))])
  assert(known.length===12 && known.every(Boolean),'unrecognized member')
  checkEscrow(asset,proof,balance,request)
  const call={chainId:4663,from:guardian,to:box,value:0n,data:access.encodeFunctionData('setPaused',[false])}
  assert.equal(await provider.call({...call,blockTag}),'0x','opening simulation failed')
  assert.equal((await provider.getBlock(receipt.blockNumber))?.hash,canonical)
  assert.equal((await provider.getBlock(blockTag))?.hash,head.hash)
  return {blockTag,call}
}
