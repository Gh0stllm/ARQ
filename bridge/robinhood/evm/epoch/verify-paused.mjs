// Read-only post-deployment checks. Never connect to a signing provider.
import {ethers as e} from 'ethers'
import {readFileSync as read, existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {rosterCommitment} from './instant.mjs'
import {chain} from '../../../../evm/epoch-certificate.mjs'
const [file,expectedHash]=process.argv.slice(2)
const draft=JSON.parse(read(file))
const {transaction:tx,from,expectedContract:box,nonce,members,commitment}=draft
assert.equal(draft.stage,'instant')
assert.equal(e.keccak256(tx.data),expectedHash)
assert.equal(draft.initCodeKeccak256,expectedHash)
assert.equal(e.getCreateAddress({from,nonce}),box)
assert.equal(members.length,12)
assert.equal(new Set(members.map(e.getAddress)).size,12)
assert.equal(commitment,rosterCommitment(JSON.parse(read(new URL('../../../../ops/failover/standby-roster.json',import.meta.url)))))
const ceiling=BigInt(tx.gas)*BigInt(tx.maxFeePerGas)
assert(ceiling<=e.parseEther('0.00007'))
const rpc=new e.JsonRpcProvider('https://rpc.mainnet.chain.robinhood.com',4663,
  {staticNetwork:true,cacheTimeout:-1,batchMaxCount:1})
async function check(){
  assert.equal(BigInt(await rpc.send('eth_chainId',[])),4663n)
  const blockTag=await rpc.getBlockNumber()
  const logged=file.replace(/\.json$/,'.txhash')
  assert.notEqual(file,logged)
  if(!existsSync(logged)){
    const [code,latest,pending]=await Promise.all([rpc.getCode(box,blockTag),rpc.getTransactionCount(from,'latest'),
      rpc.getTransactionCount(from,'pending')])
    console.log({blockTag,expectedContract:box,nonce,latest,pending,
      state:code==='0x' && latest===nonce && pending===nonce?'no deployment observed':'reconcile wallet before retry'})
    return
  }
  const hash=read(logged,'utf8').trim()
  assert.match(hash,/^0x[0-9a-fA-F]{64}$/)
  const [sent,receipt]=await Promise.all([rpc.getTransaction(hash),rpc.getTransactionReceipt(hash)])
  if(!receipt){console.log({state:'waiting for receipt',hash});return}
  assert(sent && sent.from===from && !sent.to && sent.nonce===nonce && sent.value===0n && sent.chainId===4663n)
  assert.equal(sent.data,tx.data)
  const walletLimit=sent.gasLimit*(sent.maxFeePerGas??sent.gasPrice)
  console.log({hash,approvedETH:'0.00007',requestedETH:e.formatEther(ceiling),
    signedMaximumETH:e.formatEther(walletLimit),chargedETH:e.formatEther(receipt.fee),
    gasUsed:String(receipt.gasUsed),signedGas:String(sent.gasLimit),signedPrice:String(sent.maxFeePerGas??sent.gasPrice),
    requestedGas:String(BigInt(tx.gas)),requestedPrice:String(BigInt(tx.maxFeePerGas))})
  if(walletLimit>e.parseEther('0.00007')||receipt.fee>ceiling){
    console.error('WARNING wallet maximum or receipt fee exceeded authorized ceiling')
    process.exitCode=2
  }
  assert.equal(receipt.status,1)
  assert.equal(receipt.contractAddress,box)
  assert.equal(receipt.blockHash,(await rpc.getBlock(receipt.blockNumber)).hash)
  const readAll=async(address,fields)=>{
    assert.notEqual(await rpc.getCode(address,blockTag),'0x')
    const c=new e.Contract(address,Object.entries(fields).map(([m,t])=>'function '+m+'() view returns('+t+')'),rpc)
    return Object.fromEntries(await Promise.all(Object.keys(fields).map(async m=>[m,await c[m]({blockTag})])))
  }
  const asset=await readAll(box,{ARQ:'bytes32',guardian:'address',TOKEN:'address',verifier:'address',paused:'bool',
    reserve:'uint256',depositNonce:'uint256',capacity:'uint256',singleLimit:'uint256',dayLimit:'uint256',generation:'uint64'})
  const verifier=e.getCreateAddress({from:box,nonce:1})
  const u=10n**18n
  assert.deepEqual(asset,{ARQ:'0x'+chain,guardian:from,TOKEN:e.getAddress('0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'),
    verifier,paused:true,reserve:0n,depositNonce:0n,capacity:10n*u,singleLimit:u,dayLimit:2n*u,generation:1n})
  assert.deepEqual(await readAll(verifier,{escrow:'address',rosterCommitment:'bytes32',first:'uint64',epoch:'bytes32'}),
    {escrow:box,rosterCommitment:commitment,first:0n,epoch:e.ZeroHash})
  const v=new e.Contract(verifier,['function member(address) view returns(bool)'],rpc)
  for(const seat of members)assert(await v.member(seat,{blockTag}))
  const token=new e.Contract(asset.TOKEN,['function balanceOf(address) view returns(uint256)'],rpc)
  assert.equal(await token.balanceOf(box,{blockTag}),0n)
  console.log({state:'deployed, empty, paused, awaiting handover',box,verifier,hash,blockTag,
    confirmations:blockTag-receipt.blockNumber+1,fee:e.formatEther(receipt.fee)})
}
try{await check()}finally{rpc.destroy()}
