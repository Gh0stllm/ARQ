import {reconcile,state,proofURL} from './votes.mjs'
const labels={included:'Voted · in certificate',voted:'Voted · outside certificate',unknown:'Vote unconfirmed'}
const el=(tag,cls,text)=>{
  const n=document.createElement(tag)
  if(cls)n.className=cls
  if(text!==undefined)n.textContent=text
  return n
}
let lastFeed=null, request=null
async function load(){
  if(!request)request=fetch('/v1/participation',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(3200)})
    .then(r=>{if(!r.ok)throw Error();return r.json()})
    .then(data=>{if(Array.isArray(data?.blocks))lastFeed=data})
    .catch(()=>{}).finally(()=>{request=null})
  return request
}

function inspect(b,r,i,button){
  const s=state(r,i),dlg=el('dialog','seat-detail')
  dlg.setAttribute('aria-label','Validator '+i)
  const dismiss=el('button','dismiss','×')
  dismiss.setAttribute('aria-label','Close')
  dismiss.onclick=()=>dlg.close()
  const link=el('a',null,'Open block #'+b.height+' ↗')
  link.href='/#block/'+b.height;link.onclick=()=>dlg.close()
  dlg.append(dismiss,el('small',null,'SERVER '+('ABC'[i>>2])+'   /   CATEGORY 5'),
      el('h2',null,'Validator '+i),el('strong',s,labels[s]))
  dlg.append(el('p',null,s==='included'?'This seat’s ML-DSA-87 and SLH-DSA signatures are in the published block certificate.':
    s==='voted'?'The reader verified both signatures for this block. The published certificate reached quorum without this vote.':
    'A matching vote has not been observed. This alone cannot establish whether the validator is offline.'))
  const url=proofURL(b.height,i,s)
  if(url){
    const a=el('a','download-vote','Download V'+i+' vote ↓')
    a.href=url;a.download=b.height+'-V'+i+'.vote';dlg.append(a)
    if(s==='voted')dlg.append(el('small','window','Extra votes remain available for up to 32 blocks.'))
  }
  dlg.append(link)
  dlg.onclose=()=>{dlg.remove();if(button.isConnected)button.focus({preventScroll:true})}
  dlg.onclick=e=>{if(e.target===dlg&&e.clientX<dlg.getBoundingClientRect().left)dlg.close()}
  document.body.append(dlg);dlg.showModal()
}

export function createBoard(container,{map=false,history=false}={}){
  const board=el('section','participation')
  const title=el('div','vote-title'),heading=el('h2',null,'Validator votes')
  const action=el('a','map-link',map?'View map ↗':'Block ↗')
  title.append(heading,action)
  const meta=el('div','vote-meta')
  const totals=el('div','totals')
  const voted=el('b'),cert=el('b')
  for(const [type,txt,n] of [['voted','Voted',voted],['included','In certificate',cert]]){
    const cell=el('div',type)
    cell.append(el('i'),el('span',null,txt),n);totals.append(cell)
  }
  const lights=el('div','lights')
  if(map)lights.id='seat-lights'
  const cells=[]
  for(let j=0;j<3;j++){
    const row=el('div','host-row')
    const label=el('span','host-label','Server '+('ABC'[j]))
    row.append(label)
    for(let i=j*4;i<j*4+4;i++){
      const btn=el('button','seat')
      btn.type='button';btn.disabled=true
      btn.append(el('i','dot'),el('b',null,'V'+i),el('i','diamond'))
      row.append(btn);cells.push(btn)
    }
    lights.append(row)
  }
  const note=el('p','vote-note','Waiting for the latest certificate…')
  const trace=el('div','vote-trace')
  board.append(title,meta,totals,lights,note)
  if(history) board.append(trace)
  container.replaceChildren(board)
  let current=null, retry, serial=0, key='', lastTrace=''
  function paint(b,feed){
    const r=reconcile(b,feed)
    const id=JSON.stringify([b.height,b.archive_sha256,r])
    if(id===key)return r
    key=id
    action.href=map?'/validators/':'/#block/'+b.height
    meta.textContent='BLOCK #'+b.height+'   /   '+(r?'QUORUM '+(r.count===12?8:3)+' OF '+r.count:'UNAVAILABLE')
    voted.textContent=r?(r.voted.length<r.count?'≥':'')+r.voted.length:'—'
    cert.textContent=r?r.certificate.length:'—'
    note.textContent=!r?'No matching certificate data.':r.count===4?'Historical four-seat certificate.':
      r.voted.length===12?'All 12 votes verified. Select a seat to inspect its signature.':
      r.observed?'Unlit dots mean no matching vote has been observed.':'Certificate only. Other votes are unconfirmed.'
    for(const [i,btn] of cells.entries()){
      const s=state(r,i),text='V'+i+' · '+labels[s]+' · Block '+b.height
      btn.parentElement.hidden=r?.count===4&&i>=4
      btn.dataset.state=s
      btn.title=text;btn.setAttribute('aria-label',text)
      btn.disabled=!r
      btn.onclick=()=>inspect(b,r,i,btn)
    }
    if(!document.body.classList.contains('motion-off')&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      for(const [i,n] of cells.entries())if(!n.disabled&&n.dataset.state!=='unknown')
        n.animate([{transform:'translateY(2px)',filter:'brightness(1.8)'},{transform:'translateY(0)',filter:'brightness(1)'}],{duration:420,delay:i*29})
    }
    return r
  }
  function timeline(blocks){
    const rows=blocks.slice(0,20).reverse().map(b=>[b,reconcile(b,lastFeed)]).filter(([,r])=>r?.count===12)
    const stamp=JSON.stringify(rows.map(([b,r])=>[b.height,r.voted]))
    if(lastTrace===stamp)return
    lastTrace=stamp
    trace.replaceChildren(el('h3',null,'Last '+rows.length+' blocks'))
    for(let i=0;i<12;i++){
      const row=el('div','history-line')
      row.append(el('span',null,'V'+i))
      for(const [b,r] of rows){
        const s=state(r,i),cell=el('a',s)
        cell.href='/#block/'+b.height;cell.title='V'+i+' · #'+b.height+' · '+labels[s]
        cell.setAttribute('aria-label',cell.title);row.append(cell)
      }
      trace.append(row)
    }
    trace.append(el('p','vote-note','Oldest to newest. Gold marks certificate seats, mint marks additional votes and gray means unknown.'))
  }
  return function update(b,blocks=[]){
    if(!b||!board.isConnected)return
    if(current?.height===b.height&&current.archive_sha256===b.archive_sha256)return
    current=b
    const id=++serial
    clearTimeout(retry)
    paint(b,lastFeed)
    if(history)timeline(blocks)
    const check=async attempt=>{
      if(id!==serial||!board.isConnected)return
      await load()
      if(id!==serial||!board.isConnected)return
      const r=paint(b,lastFeed)
      if(history)timeline(blocks)
      if(r?.count===12&&r.voted.length<12&&attempt<3&&(!lastFeed?.blocks?.length||lastFeed.blocks[0].height-b.height<32))
        retry=setTimeout(()=>check(attempt+1),[420,930,1400][attempt])
    }
    if(b.height>=79125)check(0)
  }
}
