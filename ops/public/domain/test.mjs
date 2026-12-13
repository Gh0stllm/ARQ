import assert from 'node:assert/strict'
import test from 'node:test'
import handle from './functions/arq-rpc.mjs'
const url='https://arq.fyi/rpc'

test('landing page and CORS preflight never reach the node',async()=>{
 const page=await handle(new Request(url))
 const html=await page.text()
 assert.match(html,/1095913729/)
 assert.ok(html.includes('<code id="url">https://rpc.arq.fyi</code>'))
 const preflight=await handle(new Request(url,{method:'OPTIONS'}))
 assert.equal(preflight.status,204)
 assert.equal(preflight.headers.get('access-control-allow-origin'),'*')
 assert.match(preflight.headers.get('access-control-allow-methods'),/POST/)
})

test('only the RPC body reaches the fixed endpoint',async t=>{
 const body=JSON.stringify({jsonrpc:'2.0',id:5,method:'eth_chainId',params:[]})
 const stub=t.mock.method(globalThis,'fetch',async(address,init)=>{
  assert.equal(address,'https://vmi3773799.contaboserver.net/evm/rpc')
  assert.deepEqual(init.headers,{'Content-Type':'application/json'})
  assert.equal(init.redirect,'error')
  assert.equal(new TextDecoder().decode(init.body),body)
  return Response.json({jsonrpc:'2.0',id:5,result:'0x41525101'})
 })
 const req=new Request(url+'?url=unused',{method:'POST',headers:{cookie:'test',authorization:'test'},body})
 const r=await handle(req)
 assert.equal((await r.json()).result,'0x41525101')
 assert.equal(r.headers.get('cache-control'),'no-store')
 assert.equal(stub.mock.callCount(),1)
})

test('oversize, unsupported method, and timeout fail without retry',async t=>{
 const stub=t.mock.method(globalThis,'fetch',async()=>{throw Error('timeout')})
 assert.equal((await handle(new Request(url,{method:'POST',body:'x'.repeat(131073)}))).status,413)
 assert.equal((await handle(new Request(url,{method:'PUT'}))).status,405)
 assert.equal((await handle(new Request(url,{method:'POST',body:'{}'}))).status,504)
 assert.equal(stub.mock.callCount(),1)
})
