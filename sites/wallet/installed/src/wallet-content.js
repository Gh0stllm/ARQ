(()=>{
 if(location.href!=='https://wallet.arq.fyi/'||window!==top)return
 const origin=location.origin
 function notify(){window.postMessage({channel:'GH0ST:installed'},origin)}
 let busy=false,gesture=0
 // Accept only a fresh, trusted click or Enter, and only a public intent.
 for(const name of ['click','keydown'])addEventListener(name,e=>{
  if(e.isTrusted&&(name==='click'||e.key==='Enter'))gesture=performance.now()+900
 },true)
 addEventListener('message',async e=>{
  if(location.href!==origin+'/'||e.source!==window||e.origin!==origin)return
  const d=e.data
  if(d?.channel==='GH0ST:discover'){notify();return}
  if(d?.channel!=='GH0ST:open'||busy||!gesture||gesture<performance.now()||!/^[a-f0-9-]{36}$/.test(d.id))return
  const q=d.intent
  if(!q||!['connect','draft'].includes(q.kind))return
  const intent=q.kind==='connect'?{kind:'connect'}:{kind:'draft',from:q.from,to:q.to,asset:q.asset,amount:q.amount}
  if(JSON.stringify(intent).length>430)return
  busy=true;gesture=0
  try{
   const r=await chrome.runtime.sendMessage({dashboard:intent})
   window.postMessage({channel:'GH0ST:public',id:d.id,address:r?.address,error:!!r?.error},origin)
  }catch{window.postMessage({channel:'GH0ST:public',id:d.id,error:true},origin)}
  finally{busy=false}
 })
 notify()
})()
