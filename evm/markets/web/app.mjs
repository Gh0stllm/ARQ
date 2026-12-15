// Announcement only. No synthetic balances or trading controls.
const $=id=>document.getElementById(id)
const pause=$('motion'),media=matchMedia('(prefers-reduced-motion: reduce)')
function motion(paused){
 document.body.classList.toggle('still',paused)
 pause.textContent=paused?'Play motion':'Pause motion'
}
pause.onclick=()=>motion(!document.body.classList.contains('still'))
media.onchange=()=>motion(media.matches)
motion(media.matches)
async function head(){
 if(document.hidden)return
 try{
  const r=await fetch('https://rpc.arq.fyi/',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'omit',redirect:'error',
   body:JSON.stringify(['eth_chainId','eth_blockNumber'].map((method,id)=>({jsonrpc:'2.0',method,id,params:[]}))),signal:AbortSignal.timeout(6500)})
  const data=await r.json(),h=Number(data.find(x=>x.id===1)?.result)
  if(!r.ok||data.find(x=>x.id===0)?.result!=='0x41525101'||!Number.isSafeInteger(h)||h<93200)throw Error()
  $('block').textContent='ARQ mainnet · #'+h.toLocaleString('en-US')+' ↗'
 }catch{$('block').textContent='ARQ explorer ↗'}
}
head();setInterval(head,10000)
