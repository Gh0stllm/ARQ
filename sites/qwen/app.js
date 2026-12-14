import {ready} from './mainnet.bundle.js';
import {showFees} from './fees.js';
import {trace,live,sources} from './activity.js';
import {animate} from './ghost.js';
const $=id=>document.getElementById(id);
const dom=(tag,cls='',text='')=>{const el=document.createElement(tag);el.className=cls;el.textContent=text;return el};
function icon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use=document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#'+name);svg.append(use);svg.setAttribute('aria-hidden','true');return svg;
}
function button(name,label,action,cls=''){
  const el=dom('button',cls,label);el.prepend(icon(name));el.onclick=action;return el;
}
const mobile=()=>matchMedia('(max-width:900px)').matches;
const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
const bytes=s=>new TextEncoder().encode(s).length;
const wait=n=>new Promise(r=>setTimeout(r,n));
const storage='arq-qwen-1', input=$('question'), thread=$('thread');
let chats=[],current='',pending=null,profile=null,stopAnimations=[],storageOK=true;
const active=()=>chats.find(c=>c.id===current);
const notice=msg=>{$('notice').textContent=msg;$('notice').hidden=!msg};
try{
  const saved=JSON.parse(sessionStorage.getItem(storage));
  if(saved){chats=saved.chats;current=saved.current;pending=saved.pending}
}catch{storageOK=false}
function save(){
  try{
    // Keep only recent full certificate downloads in tab storage. Text stays available.
    const records=chats.flatMap(c=>c.rows).filter(r=>r.proof).sort((a,b)=>b.at-a.at);
    for(const old of records.slice(10))delete old.proof;
    sessionStorage.setItem(storage,JSON.stringify({chats,current,pending}));storageOK=true;
  }catch{
    storageOK=false;
    try{sessionStorage.removeItem(storage)}catch{}
  }
}
animate($('ghost'),$('pet'));
function toggle(open){
  if(mobile()){
    document.body.classList.toggle('open',open);document.querySelector('main').inert=open;
  }else document.body.classList.toggle('collapsed',!open);
}
$('hide').onclick=$('shade').onclick=()=>toggle(false);
$('show').onclick=()=>toggle(true);
matchMedia('(max-width:900px)').addEventListener('change',()=>{
  document.querySelector('main').inert=false;document.body.classList.remove('open');
});
function select(id){
  if(active())active().draft=input.value;
  current=id;
  input.value=active()?.draft||'';
  if(mobile())toggle(false);
  notice('');render();save();update();
}
function newChat(){select('');input.focus()}
$('new').onclick=$('miniNew').onclick=newChat;
if(!navigator.platform.includes('Mac'))$('kbd').textContent='Ctrl K';
document.addEventListener('keydown',e=>{
  if($('details').open||document.body.classList.contains('activityOpen'))return;
  if(e.key==='Escape'&&mobile())toggle(false);
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();newChat()}
});
function sidebar(){
  const nav=$('chats');nav.replaceChildren();
  if(!chats.length)nav.append(dom('p','','Your chats will appear here.'));
  for(const chat of chats){
    const item=dom('div',chat.id===current?'current':'');
    const label=dom('button','select',chat.title);label.title=chat.title;
    label.onclick=()=>select(chat.id);item.append(label);
    if(chat.id!==pending?.chat){
      const del=button('cross','',()=>{
        dialog('Delete this chat?',['This removes the conversation and its receipts from this tab.']);
        const ok=dom('button','download','Delete chat');
        ok.onclick=()=>{
          $('details').close();chats=chats.filter(c=>c!==chat);
          if(chat.id===current)select('');else{sidebar();save()}
        };
        $('body').append(ok);
      },'icon');
      del.setAttribute('aria-label','Delete '+chat.title);item.append(del);
    }
    nav.append(item);
  }
}
function dialog(title,lines){
  $('heading').textContent=title;$('body').replaceChildren(...lines.map(v=>dom('p','',v)));
  if(!$('details').open)$('details').showModal();
}
$('close').onclick=()=>$('details').close();
$('details').onclick=e=>{const d=$('details'),b=d.getBoundingClientRect();
  if(e.target===d&&(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom))d.close()};
$('model').onclick=$('about').onclick=()=>{
  dialog('How it works',[
    'ARQ mainnet stores the Qwen3 1.7B weights. Regular chat runs on the ARQ execution layer, where four copies of the model answer on one server. The service checks that the replies match and verifies two Category 5 signatures per AI worker before showing an answer.',
    'The starting block is the latest verified ARQ block when generation begins. The AI workers include its reference in your signed receipt. Only the receipt hash goes into the block.',
    'The service queues a hash of the signed receipt for a batch on ARQ mainnet. Follow the block link to check the proof. Your chat needs no wallet or gas.',
    'The signatures confirm agreement. Qwen can still be wrong.',
    'A monitor checks the 12 mainnet validators and their five-second block target. If quorum checks fail or blocks fall behind, chat pauses.',
    profile?.ready?'Last checked block #'+profile.height+' · '+profile.occupied+' of '+profile.capacity+' request slots in use.':'Chat is reconnecting.'
  ]);
  const link=dom('a','','View the code and benchmarks ↗');link.href='https://github.com/Gh0stllm/ARQ/tree/release/arq-evm/ops/qwen';link.target='_blank';link.rel='noopener';$('body').append(link);
};
$('privacy').onclick=()=>dialog('Your conversation',[
  'Chats stay in this browser tab. Reloading the tab restores recent conversations. Delete a chat from the sidebar to remove its local copy.',
  'Each question goes to ARQ’s Qwen server with up to four recent exchanges. You can reconnect to a completed request for up to five minutes. Only the receipt hash is published. Your messages stay out of the public ledger.',
  'Avoid private keys, passwords and personal data. Downloaded receipts include the question, answer and any conversation used as context.'
]);
function receipt(row){
  dialog('Signed answer',[
    '4 of 4 AI workers agreed. The server checked ML-DSA-87 and SLH-DSA-SHAKE-256s from each one.',
    row.tokens+' output tokens · '+row.history+' earlier exchanges in context.',
    'Certificate commitment'
  ]);
  $('body').append(dom('div','root',row.root));
  if(row.queued)$('body').append(inclusionLink(row));
  if(!row.proof){$('body').append(dom('p','','Full downloads are available for the ten most recent answers.'));return}
  $('body').append(dom('p','','This file includes your prompt and conversation context. Keep it private.'));
  const dl=dom('button','download','Download signed receipt');
  dl.onclick=()=>{
    const link=dom('a');link.download='qwen-'+row.root.slice(0,12)+'.json';
    link.href=URL.createObjectURL(new Blob([JSON.stringify(row.proof)],{type:'application/json'}));
    link.click();setTimeout(()=>URL.revokeObjectURL(link.href),15000);
  };
  $('body').append(dl);
}
function update(){
  const n=bytes(input.value);
  $('count').textContent=n>395?n+' / 512 bytes':'';
  input.style.height='auto';input.style.height=input.scrollHeight+'px';
  $('send').disabled=!!pending||!profile?.ready||!input.value.trim()||n>512;
  input.placeholder=pending?'Waiting for Qwen…':active()?'Ask a follow-up…':'Ask Qwen anything…';
  for(const b of $('starters').children)b.disabled=!!pending;
}
async function status(){
  try{
    const r=await fetch('/api/status',{cache:'no-store',signal:AbortSignal.timeout(5000)});
    if(!r.ok)throw Error();profile=await r.json();
  }catch{profile=null}
  if(!ready(profile))profile=null;
  live(profile);
  $('health').classList.toggle('online',!!profile?.ready);
  $('network').textContent=profile?.ready?'12 validators':profile?'Paused':'Reconnecting';
  $('health').title=profile?.ready?'ARQ block #'+profile.height:'Chat pauses if mainnet checks are unavailable.';
  if(!profile?.ready&&!pending)notice('Chat paused while ARQ checks the network. We’ll reconnect automatically.');
  else if($('notice').textContent.startsWith('Chat paused'))notice('');
  update();
}
function rich(text){
  const box=dom('div','answer');
  for(const [i,part] of text.split('```').entries()){
    if(i%2){const pre=dom('pre');pre.append(dom('code','',part.replace(/^[\w+-]*\n/,'')));box.append(pre);continue}
    for(const s of part.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)){
      if(s.startsWith('**')&&s.endsWith('**'))box.append(dom('strong','',s.slice(2,-2)));
      else if(s.length>1&&s.startsWith('`')&&s.endsWith('`'))box.append(dom('code','',s.slice(1,-1)));
      else box.append(s);
    }
  }
  return box;
}
function assistant(){
  const row=dom('article','row'),head=dom('div','rowhead');
  const canvas=dom('canvas');canvas.width=820;canvas.height=340;
  head.append(canvas,'Qwen');row.append(head);
  return {row,canvas};
}
function inclusionLink(r){
  const a=dom('a','inclusion','Awaiting block');
  if(!/^[a-f0-9]{64}$/.test(r.root))return a;
  a.href='https://explorer.arq.fyi/qwen/#receipt/'+r.root;
  a.target='_blank';a.rel='noopener noreferrer';
  let tries=0;
  async function check(){
    if(!a.isConnected)return;
    if(document.hidden){setTimeout(check,4000);return;}
    try{
      const response=await fetch('/v1/qwen/'+r.root,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(6000)});
      if(response.ok){
        const proof=await response.json();
        if(proof.receipt===r.root && Number.isSafeInteger(proof.height) && proof.height>=61160){
          a.textContent='Block #'+proof.height+' · Verify ↗';a.classList.add('landed');return;
        }
      }
    }catch{}
    if(++tries<24)setTimeout(check,tries<7?2000:6000);
    else a.textContent='Check inclusion ↗';
  }
  queueMicrotask(check);
  return a;
}
function drawReply(r,question){
  const {row,canvas}=assistant();
  row.append(rich(r.text),sources(r.sources||r.proof?.request?.sources));
  showFees(row,question);
  if(r.clipped)row.append(dom('small','','Answer limit reached. Ask Qwen to continue.'));
  const tools=dom('div','tools');
  const copy=button('copy','Copy',async()=>{
    try{await navigator.clipboard.writeText(r.text);copy.replaceChildren(icon('tick'),'Copied')}
    catch{copy.textContent='Select the answer to copy'}
    setTimeout(()=>copy.replaceChildren(icon('copy'),'Copy'),1800);
  });
  tools.append(button('check','4/4 signed',()=>receipt(r),'receipt'),copy);
  if(r.queued)tools.append(inclusionLink(r));
  row.append(tools);$('messages').append(row);stopAnimations.push(animate(canvas,null,true));
}
function showProgress(d){
  const bar=$('progress');if(!bar)return;
  trace(d,receipt);
  const steps=[0,1,2,3].map(i=>dom('b',d.seats?.includes(i)?'lit':''));
  const label=d.ahead?d.ahead+' ahead in queue':d.state==='signing'?'Checking signatures · '+d.seats.length+'/4':
    d.state==='retry'?'Reconnecting…':'Generating on four AI workers…';
  if(bar.textContent!==label)bar.replaceChildren(...steps,dom('span','',label));
}
function bottom(){requestAnimationFrame(()=>{thread.scrollTop=thread.scrollHeight})}
function render(){
  for(const stop of stopAnimations)stop();
  stopAnimations=[];sidebar();$('messages').replaceChildren();
  const chat=active();
  trace(chat?.rows.findLast(r=>!r.mine),receipt);
  document.body.classList.toggle('talking',!!chat);
  thread.hidden=!chat;
  if(!chat)return;
  for(const [index,row] of chat.rows.entries()){
    if(row.mine)$('messages').append(dom('article','row mine',row.text));
    else drawReply(row,chat.rows[index-1]?.mine ? chat.rows[index-1].text : undefined);
  }
  if(pending?.chat===current){
    const {row,canvas}=assistant(),bar=dom('div','progress');
    canvas.classList.add('thinking');row.classList.add('working');
    row.firstChild.replaceChildren(canvas);bar.id='progress';bar.setAttribute('role','status');
    row.append(bar);$('messages').append(row);stopAnimations.push(animate(canvas,null,true));showProgress({});
  }
  bottom();
}
function finish(data,message){
  const chat=chats.find(c=>c.id===pending.chat);
  pending=null;
  if(message){
    chat.draft=chat.rows.pop().text;
    if(chat.id===current){input.value=chat.draft;notice(message)}
  }else{
    chat.rows.push({at:Date.now(),text:data.result.text,history:data.history,tokens:data.result.tokens,
      clipped:data.result.stop==='limit',proof:data,root:data.root,queued:data.queued===true,anchor:data.request.anchor,
      sources:data.request.sources,requestHash:data.requestHash,inputTokens:data.inputTokens,elapsed:data.elapsed});
    if(chat.rows.length>80)chat.rows.splice(0,2);
  }
  save();render();update();
  if(!storageOK)notice('Tab storage is unavailable. Keep this page open to see your answers.');
}
async function follow(first){
  const {id,chat}=pending;
  const turns=chats.find(c=>c.id===chat).rows.slice(-9).map(r=>r.text);
  const until=Date.now()+240000;
  let posting=first;
  while(pending?.id===id&&Date.now()<until){
    let r,data;
    try{
      r=await fetch(posting?'/api/ask':'/api/poll',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(posting?{id,turns}:{id}),signal:AbortSignal.timeout(8000)});
      posting=false;
      if(r.ok)data=await r.json();
    }catch{
      posting=false;showProgress({state:'retry'});await wait(2000);continue;
    }
    if(!r.ok){
      if(r.status===429&&pending.sent){await wait(3000);continue}
      const errors={400:'Use plain text up to 512 bytes and avoid chat control markers.',403:'Reopen qwen.arq.fyi to send a message.',
        404:'The request expired or was interrupted. Your question is ready to retry.',409:'This request changed. Try again.',
        429:'Chat is busy. Try again once a slot opens.',413:'Please shorten your question.'};
      if(r.status>=500&&pending.sent){showProgress({state:'retry'});await wait(3000);continue}
      return finish(null,errors[r.status]||'Chat is temporarily unavailable. Try again shortly.');
    }
    if(data.state==='complete'){
      if(data.keys?.length!==4||!data.root||!data.certificate||!data.result?.text)return finish(null,'Missing signed result.');
      return finish(data);
    }
    if(r.status!==202)return finish(null,data.state==='length'?'Please shorten your question.':'Couldn’t certify this reply. Please try again.');
    if(!pending.sent){pending.sent=true;save()}
    showProgress(data);await wait(900);
  }
  if(pending?.id===id)finish(null,'Response timed out. Your question is ready to retry.');
}
$('composer').onsubmit=e=>{
  e.preventDefault();
  if($('send').disabled)return;
  const text=input.value.trim();
  if(!current){
    current=uid();chats.unshift({id:current,title:text,rows:[]});
    if(chats.length>24)chats.pop();
  }
  const chat=active();if(!chat.rows.length)chat.title=text;chat.rows.push({mine:true,text});chat.draft='';
  chats=[chat,...chats.filter(c=>c!==chat)];
  pending={id:uid(),chat:current};input.value='';notice('');save();render();update();
  if(mobile())input.blur();follow(true);
};
input.oninput=update;
input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('composer').requestSubmit()}};
for(const b of $('starters').children)b.onclick=()=>{
  input.value=b.dataset.q;update();
  if(profile?.ready)$('composer').requestSubmit();else input.focus();
};
input.value=active()?.draft||'';
render();update();status();
setInterval(()=>{if(!document.hidden)status()},2500);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)status()});
if(pending)follow(false);
