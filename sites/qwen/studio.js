import {animate} from './ghost.js'
import {ready} from './mainnet.bundle.js'
import {live} from './activity.js'

export const $=id=>document.getElementById(id)
export const hash=s=>typeof s==='string' && /^[0-9a-f]{64}$/.test(s)
export const post=(url,data,ms=13000)=>fetch(url,{method:'POST',body:JSON.stringify(data),
  headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(ms)})
export const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))

function node(tag,cls,text=''){
  const el=document.createElement(tag)
  el.className=cls
  el.textContent=text
  return el
}
function link(url,title){
  const a=node('a','',title)
  a.href=url
  a.target='_blank'
  a.rel='noopener noreferrer'
  return a
}

export function studio({name,about,validate,submit}){
  const gpt=!!$('limit'), mobile=matchMedia('(max-width:900px)')
  const q=$('question'), ok=$('ok'), history=[]
  let active, busy=false, stop, online=false
  animate($('ghost'),$('pet'))
  function sidebar(open){
    if(mobile.matches){
      document.body.classList.toggle('open',open)
      document.querySelector('main').inert=open
      if(open)$('hide').focus()
    }else document.body.classList.toggle('collapsed',!open)
  }
  mobile.onchange=()=>{
    document.body.classList.remove('open','collapsed')
    document.querySelector('main').inert=document.body.classList.contains('activityOpen')
  }
  $('show').onclick=()=>sidebar(true)
  $('hide').onclick=$('shade').onclick=()=>sidebar(false)
  $('about').onclick=$('mode').onclick=$('model').onclick=$('privacy').onclick=()=>{
    $('heading').textContent=name+(gpt?' on staging':' on mainnet')
    $('body').replaceChildren(...about.map(text=>node('p','',text)))
    if(!gpt)$('body').append(link('https://docs.arq.fyi/','Read the ARQ docs ↗'))
    $('details').showModal()
  }
  $('close').onclick=()=>$('details').close()
  function notice(text=''){
    $('notice').hidden=!text
    $('notice').textContent=text
  }
  function update(){
    const valid=validate(q.value)
    $('send').disabled=busy||!online||!valid||!!(ok&&!ok.checked)
    for(const b of document.querySelectorAll('#question,#ok,#limit,#new,#miniNew,#chats button,#starters button'))b.disabled=busy
  }
  function edit(text){
    q.value=text
    if(ok)ok.checked=false
    q.style.height='auto'
    q.style.height=q.scrollHeight+'px'
    update()
  }
  q.oninput=()=>edit(q.value)
  if(ok){ok.checked=false;ok.onchange=update}
  if(gpt)$('limit').onchange=update
  for(const b of document.querySelectorAll('#starters button')){
    b.onclick=()=>{edit(b.dataset.q);q.focus()}
  }
  $('composer').onsubmit=e=>{
    e.preventDefault()
    update()
    if(!$('send').disabled)submit(q.value)
  }
  function choose(r){
    active=r
    $('thread').hidden=!r
    document.body.classList.toggle('talking',!!r)
    $('messages').replaceChildren(...(r?[r.mine,r.reply]:[]))
    $('chats').replaceChildren()
    if(!history.length)$('chats').append(node('p','','Your runs appear here until you reload.'))
    for(const item of history){
      const row=node('div',item===r?'current':'')
      const btn=node('button','select',item.mine.textContent)
      btn.onclick=()=>{choose(item);edit('')}
      row.append(btn)
      $('chats').append(row)
    }
    if(mobile.matches)sidebar(false)
    render()
  }
  $('miniNew').onclick=$('new').onclick=()=>{
    if(!busy){choose(null);edit('');q.focus()}
  }
  document.addEventListener('keydown',e=>{
    if($('details').open)return
    if(e.key==='Escape'&&document.body.classList.contains('open'))sidebar(false)
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!document.body.classList.contains('activityOpen')){
      e.preventDefault()
      $('new').click()
    }
  })
  function render(){
    const r=active, blocks=r?.blocks||[]
    $('step').textContent=r?.phase||'Ready for input'
    $('flow').className=busy?'busy':r?.done?'done':'idle'
    $('votes').textContent=gpt?(blocks.length?'4 / 4 dual votes':'Awaiting votes'):'8 of 12 quorum · 20 tokens per block'
    $('peers').hidden=!gpt
    for(const p of $('peers').children)p.classList.toggle('signed',gpt&&blocks.length>0)
    $('trace').replaceChildren()
    if(!r)return
    r.status.textContent=r.phase+' · '+r.n+' / '+r.total+' tokens'
    r.answer.textContent=r.text
    r.copy.hidden=!r.text
    r.meter.value=r.n
    $('trace').append(node('div','summary',r.n+' / '+r.total+' tokens'))
    for(const b of blocks){
      const text='#'+b.height+'  ·  '+b.size+' tokens'
      if(gpt){
        const detail=node('details','receipt')
        detail.append(node('summary','',text+' · '+b.seconds.toFixed(2)+'s'),node('code','','State root '+b.root))
        $('trace').append(detail)
      }else $('trace').append(link('https://explorer.arq.fyi/#block/'+b.height,text+' ↗'))
    }
    if(r.id&&!r.identity.childNodes.length){
      if(gpt){
        const detail=node('details','receipt')
        detail.append(node('summary','','Staging request'),node('code','',r.id))
        r.identity.append(detail)
      }else r.identity.append(link('https://explorer.arq.fyi/qwen/runs.html#'+r.id,'Inspect public run ↗'))
    }
    if(r.reference&&!r.note.childNodes.length){
      const ref=r.reference
      r.note.append(node('strong','','ARQ reference'),node('p','',ref.note),link(ref.url,'Read source ↗'))
    }
    const thread=$('thread')
    thread.scrollTop=thread.scrollHeight
  }
  function begin(text,total){
    busy=true
    const r={mine:node('div','row mine',text),reply:node('div','row'),status:node('div','summary'),
      answer:node('div','answer'),meter:node('progress',''),identity:node('div','identity'),note:node('aside','reference'),
      copy:node('button','','Copy'),blocks:[],n:0,total,text:'',phase:'Waiting for confirmation'}
    const head=node('div','rowhead'),canvas=node('canvas','thinking'),tools=node('div','tools')
    head.append(canvas,name)
    stop=animate(canvas,null,true)
    r.status.role='status'
    r.meter.setAttribute('aria-label','Confirmed tokens')
    r.meter.max=total
    r.copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(r.text);r.copy.textContent='Copied'}
      catch{r.copy.textContent='Select text to copy'}
      setTimeout(()=>r.copy.textContent='Copy',1800)
    }
    tools.append(r.identity,r.copy)
    r.reply.append(head,r.answer,r.meter,r.status,tools,r.note)
    history.unshift(r)
    if(history.length>30)history.pop()
    choose(r)
    edit('')
    return r
  }
  function finish(phase,done=false){
    stop()
    active.reply.querySelector('canvas').remove()
    active.phase=phase
    active.done=done
    busy=false
    render()
    update()
  }
  function network(p){
    online=gpt?!!p&&p.online!==false&&(p.remaining===undefined||p.remaining>45):ready(p)
    $('health').classList.toggle('online',online)
    $('network').textContent=online?(gpt?'Staging live':'12 validators'):'Paused'
    if(gpt){
      $('feedState').textContent=online?'Live':'Paused'
      $('feedState').classList.toggle('live',online)
      $('blocks').textContent=online?(p.height?'#'+p.height+' · ':'')+p.chunk+' tokens per block':'Waiting for staging'
      $('chainList').textContent=online&&p.capacity?p.occupied+' / '+p.capacity+' queue slots in use':''
    }else live(p)
    notice(online?'':gpt?'Waiting for staging to reconnect…':'Qwen is reconnecting. Your request will not be sent twice.')
    update()
  }
  choose(null)
  update()
  return {begin,render,finish,network,notice,update}
}
