(()=>{
 const url='https://wallet.arq.fyi/',pending=new Map()
 chrome.runtime.onMessage.addListener((msg,sender,respond)=>{
  if(!msg||sender.id!==chrome.runtime.id||!sender.tab||sender.frameId!==0)return
  if(msg.dashboard){
   if(sender.url!==url||sender.origin!==url.slice(0,-1)||pending.size)return
   const q=msg.dashboard
   if(!q||JSON.stringify(q).length>430)return
   if(q.kind!=='connect'&&!(q.kind==='draft'&&[q.from,q.to].every(a=>typeof a==='string'&&/^[0-9a-f]{64}$/.test(a)&&!/^0+$/.test(a))&&q.from!==q.to&&
    ['ARQ','wGH0ST'].includes(q.asset)&&typeof q.amount==='string'&&/^\d{1,30}(\.\d{1,9})?$/.test(q.amount)&&/[1-9]/.test(q.amount)))return
   const id=crypto.randomUUID(),target=chrome.runtime.getURL('hub/index.html#request='+id)
   const finish=data=>{if(pending.delete(id)){clearTimeout(timer);respond(data)}}
   const timer=setTimeout(()=>finish({error:true}),120000)
   const job={target,finish,q,source:sender.tab.id}
   pending.set(id,job)
   chrome.tabs.create({url:target,active:true}).then(t=>job.tab=t.id,()=>finish({error:true}))
   return true
  }
  const job=pending.get(msg.requestId)
  if(!job||job.target!==sender.url||job.tab!==sender.tab.id)return
  if(msg.readIntent){respond(job.q);return}
  if(job.q.kind==='connect'&&/^[0-9a-f]{64}$/.test(msg.share))job.finish({address:msg.share})
  else job.finish({error:job.q.kind!=='draft'})
  respond(true)
 })
 chrome.tabs.onRemoved.addListener(tab=>{for(const job of pending.values())if(job.tab===tab||job.source===tab)job.finish({error:true})})
})()
