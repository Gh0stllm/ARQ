// Run after a deploy or point ARQ_HOME at the homepage preview.
// Public read methods only. A redirect could change a POST into a GET.
import assert from 'node:assert/strict'
const home = new URL(process.env.ARQ_HOME || 'https://arq.fyi')
const methods = ['eth_chainId','eth_blockNumber'].map((method,id)=>({jsonrpc:'2.0',method,id,params:[]}))
async function read(url) {
  const response = await fetch(url,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(methods),
    signal:AbortSignal.timeout(15000),redirect:'error'
  })
  assert.equal(response.status,200,String(url))
  const data=await response.json()
  assert.equal(data.find(r=>r.id===0)?.result,'0x41525101',String(url))
  const height=Number(data.find(r=>r.id===1)?.result)
  assert(Number.isSafeInteger(height)&&height>0)
  return height
}
const urls=[new URL('/rpc',home),new URL('/rpc/',home),'https://rpc.arq.fyi/','https://explorer.arq.fyi/evm/rpc']
const heights=await Promise.all(urls.map(read))
assert(Math.max(...heights)-Math.min(...heights)<=3,'RPC heights diverged')
const status=await fetch(new URL('/v1/blocks?limit=5',home),{signal:AbortSignal.timeout(15000)})
const feed=await status.json()
assert.equal(feed.blocks.length,5)
assert(Math.abs(feed.height-Math.max(...heights))<=4,'Homepage feed is stale')
console.log('RPC heights',heights,'homepage',feed.height)
