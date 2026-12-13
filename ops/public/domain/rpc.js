const head=document.querySelector('#head')
const copy=document.querySelector('button')
copy.onclick=async()=>{
  try{
    await navigator.clipboard.writeText(document.querySelector('#url').textContent)
    copy.textContent='Copied'
    setTimeout(()=>{copy.textContent='Copy URL'},1800)
  }catch{copy.textContent='Select URL to copy'}
}
async function refresh(){
  try{
    const result=await fetch(location.hostname==='rpc.arq.fyi'?'/':'/rpc',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(['eth_chainId','eth_blockNumber'].map((method,id)=>({jsonrpc:'2.0',method,id,params:[]}))),
      signal:AbortSignal.timeout(6500)})
    const data=await result.json()
    const height=Number(data.find(x=>x.id===1)?.result)
    if(data.find(x=>x.id===0)?.result!=='0x41525101'||!Number.isSafeInteger(height)||height<1)throw Error()
    head.textContent='Block #'+height.toLocaleString('en-US')
    head.className='live'
  }catch{
    head.className=''
    head.textContent='Status unavailable'
  }
  setTimeout(refresh,5000)
}
refresh()
