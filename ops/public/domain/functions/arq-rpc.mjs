// Only JSON-RPC request bytes are forwarded. Never forward cookies, authorization,
// caller-supplied URLs, or upstream error pages. Never retry a submission.
export const config = { path: ['/rpc', '/rpc/'] }
const upstream = 'https://vmi3773799.contaboserver.net/evm/rpc'
const base = {
  'Cache-Control': 'no-store',
  'Netlify-CDN-Cache-Control': 'no-store',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
}
const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ARQ EVM · Mainnet RPC</title><link rel="icon" href="/assets/arq-icon.png">
<link rel="stylesheet" href="/rpc.css"><script src="/rpc.js" defer></script></head>
<body><main>
<header><a href="/"><img src="/assets/arq-icon.png" alt="">ARQ</a><span id="head" role="status">Checking mainnet…</span></header>
<section><p class="label">MAINNET &nbsp; / &nbsp; EVM</p><h1>Network <em>RPC</em></h1>
<p>Use this URL as the RPC endpoint when adding ARQ EVM to your wallet.</p>
<div class="copy"><code id="url">https://rpc.arq.fyi</code><button type="button">Copy URL</button></div>
<dl><div><dt>Network</dt><dd>ARQ EVM</dd></div><div><dt>Chain ID</dt><dd>1095913729</dd></div><div><dt>Gas token</dt><dd>wGH0ST</dd></div><div><dt>Decimals</dt><dd>18</dd></div></dl>
</section>
<footer><a href="https://arq.fyi/network/">+ Add ARQ to wallet</a><a href="https://wallet.arq.fyi/evm/">GH0ST Wallet ↗</a><a href="https://explorer.arq.fyi/">Explorer ↗</a><a href="https://docs.arq.fyi/">Docs ↗</a></footer>
</main></body></html>`
function fail(status,message){
  return Response.json({jsonrpc:'2.0',id:null,error:{code:-32000,message}}, {status,headers:base})
}
export default async function handle(req){
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:base})
  if(req.method==='GET'||req.method==='HEAD'){
    return new Response(req.method==='HEAD'?null:page,{headers:{...base,'Content-Type':'text/html; charset=utf-8'}})
  }
  if(req.method!=='POST')return fail(405,'Use POST for JSON-RPC')
  if(Number(req.headers.get('content-length'))>131072)return fail(413,'Payload too large')
  const bytes=await req.arrayBuffer()
  if(bytes.byteLength>131072)return fail(413,'Payload too large')
  try{
    const r=await fetch(upstream,{
      method:'POST',headers:{'Content-Type':'application/json'},body:bytes,
      redirect:'error',signal:AbortSignal.timeout(24000)
    })
    if(!r.ok||!r.headers.get('content-type')?.startsWith('application/json')){
      return fail(r.status===429?429:502,'RPC unavailable. Check transaction status before retrying.')
    }
    return new Response(r.body,{headers:{...base,'Content-Type':'application/json'}})
  }catch{
    return fail(504,'RPC timed out. Check transaction status before retrying.')
  }
}
