// Detect direct calls after a trusted Robinhood checkpoint. Never issue refunds,
// create ARQ credits or treat an address prefix as authorization.
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const {ethers:e}=createRequire(new URL('../../bridge/robinhood/package.json',import.meta.url))('ethers')
const escrow='0xda369b5a2109441e9d74d9e909c65d0a661ee609'
const abi=new e.Interface([
  'function depositNonce() view returns(uint256)',
  'event Deposited(uint256 indexed nonce, address indexed payer, bytes32 indexed arqRecipient, uint256 tokenAmount, uint128 units)'
])
export function decodeLate(log,expected){
  assert.equal(log.address.toLowerCase(),escrow)
  assert(!log.removed && e.isHexString(log.transactionHash,32))
  const ev=abi.parseLog(log)
  assert.equal(ev?.name,'Deposited')
  const {nonce,payer,arqRecipient,tokenAmount,units}=ev.args
  assert.equal(nonce,expected)
  assert(units>0n && units*1000000000n===tokenAmount && payer!==e.ZeroAddress && arqRecipient!==e.ZeroHash)
  return {nonce:String(nonce),tx:log.transactionHash,index:log.index,block:log.blockNumber,
          payer,arqRecipient,units:String(units),alias:arqRecipient.startsWith(e.hexlify(e.toUtf8Bytes('ARQ-EVM-0001')))}
}

export async function inspect(provider,anchor,hash,nonce){
  assert.equal(BigInt(await provider.send('eth_chainId',[])),4663n)
  assert(Number.isSafeInteger(anchor)&&anchor>0&&e.isHexString(hash,32)&&nonce>=0n)
  const tip=await provider.getBlock('latest')
  assert(tip && tip.number>=anchor && e.isHexString(tip.hash,32))
  const box=new e.Contract(escrow,abi,provider)
  const recheck=async()=>{
    assert.equal((await provider.getBlock(anchor))?.hash,hash,'old checkpoint changed')
    assert.equal((await provider.getBlock(tip.number))?.hash,tip.hash,'head changed')
  }
  await recheck()
  // The RPC prunes old storage. Reconcile every event since the pinned
  // checkpoint against today's monotonic counter, even for a zero delta.
  const end=await box.depositNonce({blockTag:tip.number})
  assert(end>=nonce,'nonce regression')
  const late=[]
  {
    for(let from=anchor+1;from<=tip.number;from+=1000){
      const rows=await provider.getLogs({address:escrow,topics:[abi.getEvent('Deposited').topicHash],
        fromBlock:from,toBlock:Math.min(tip.number,from+999)})
      for(const log of rows){
        const entry=decodeLate(log,nonce+BigInt(late.length)+1n)
        const receipt=await provider.getTransactionReceipt(entry.tx)
        assert(receipt?.status===1&&receipt.blockHash===log.blockHash&&receipt.blockNumber===entry.block)
        assert.equal((await provider.getBlock(entry.block))?.hash,log.blockHash)
        const exact=receipt.logs.find(l=>l.index===entry.index)
        assert.deepEqual(decodeLate(exact,BigInt(entry.nonce)),entry)
        late.push(entry)
      }
    }
  }
  assert.equal(nonce+BigInt(late.length),end,'missing legacy deposits')
  await recheck()
  return {anchor,checkedThrough:tip.number,hash:tip.hash,depositNonce:String(end),late}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [height,hash,nonce]=process.argv.slice(2)
  const provider=new e.JsonRpcProvider('https://rpc.mainnet.chain.robinhood.com',4663,
      {staticNetwork:true,cacheTimeout:-1,batchMaxCount:1})
  try{
    const result=await inspect(provider,Number(height),hash,BigInt(nonce))
    console.log(JSON.stringify(result))
    if(result.late.length)process.exitCode=2
  }finally{provider.destroy()}
}
