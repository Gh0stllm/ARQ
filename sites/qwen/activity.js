import {ready,participation} from './mainnet.bundle.js'
const $=id=>document.getElementById(id);
const create=(tag,cls='',text='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;return e};
const short=hash=>hash.slice(0,7)+'…'+hash.slice(-6);
const explorer='https://explorer.arq.fyi/';
function link(url,text,cls=''){
  const a=create('a',cls,text);a.href=url;a.target='_blank';a.rel='noopener';return a;
}
const narrow=matchMedia('(max-width:1160px)');
function opened(on){
  document.body.classList.toggle('activityOpen',on&&narrow.matches);
  document.body.classList.toggle('activityClosed',!on&&!narrow.matches);
  $('health').setAttribute('aria-expanded',String(on));
  if(narrow.matches){
    document.querySelector('main').inert=on;
    if(on)$('fold').focus();
  }
}
$('health').onclick=()=>opened($('health').getAttribute('aria-expanded')!=='true');
$('fold').onclick=$('backdrop').onclick=()=>{opened(false);$('health').focus()};
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&narrow.matches&&document.body.classList.contains('activityOpen')&&!$('details').open)opened(false);
});
narrow.addEventListener('change',()=>{document.querySelector('main').inert=false;opened(!narrow.matches)});
opened(!narrow.matches);
for(let n=1;n<=4;n++){
  const v=create('div','peer');v.append(create('i'),create('span','','A0'+n));$('peers').append(v);
}
function hashLink(hash){
  const btn=create('button','hash',short(hash));btn.title=hash+' · Copy';
  btn.onclick=async()=>{
    try{await navigator.clipboard.writeText(hash);btn.textContent='Copied';setTimeout(()=>btn.textContent=short(hash),1200)}
    catch{window.prompt('Copy hash',hash)}
  };
  return btn;
}
function line(label,value){
  const row=create('div','kv');row.append(create('span','',label),value);return row;
}
let activeBlock=0;
export function live(profile){
  const b=profile?.block;
  const ok=ready(profile);
  $('feedState').textContent=ok?'Live':'Paused';
  $('feedState').classList.toggle('live',!!ok);
  if(!ok){
    activeBlock=0;$('blocks').textContent='Waiting for verified blocks';$('chainList').replaceChildren();return;
  }
  if(b.height===activeBlock)return;
  activeBlock=b.height;
  const block=link(explorer+'#block/'+b.height,'','currentBlock');
  block.append(create('strong','','#'+b.height.toLocaleString('en-US')),create('span','',b.count+(b.count===1?' transaction':' transactions')));
  $('blocks').replaceChildren(block,participation(b));
  $('chainList').replaceChildren();
  for(const tx of b.txs){
    if(!/^[0-9a-f]{64}$/.test(tx.hash))continue;
    const row=link(explorer+'#tx/'+tx.hash,'','transfer');row.title=tx.hash;
    row.append(create('i','','↗'),create('span','',tx.action),create('code','',short(tx.hash)));
    $('chainList').append(row);
  }
}
export function trace(r,openProof){
  const done=!!r?.root, busy=r&&!done;
  const seats=done?[0,1,2,3]:r?.seats||[];
  const hash=r?.requestHash;
  $('flow').className=done?'done':busy?'busy':'idle';
  $('step').textContent=done?'Answer verified':!busy?'Ready for a question':
    r.ahead?r.ahead+' ahead in queue':r.state==='retry'?'Reconnecting':seats.length?'Checking signatures':hash?'Generating answer':'Preparing request';
  for(const [i,v] of [...$('peers').children].entries()){
    v.classList.toggle('signed',seats.includes(i));
    v.title='AI worker '+(i+1)+(done?' · Both signatures verified':seats.includes(i)?' · Vote received':'');
  }
  $('votes').textContent=done?'4/4 signed · 8 signatures checked':busy?seats.length+'/4 votes received':'4 AI workers';
  const box=$('trace');box.replaceChildren();
  if(!r){box.append(create('p','','Send a question to follow its request, votes and signed receipt.'));return}
  if(hash)box.append(line('Request',hashLink(hash)));
  if(r.anchor)box.append(line('Starting block',link(explorer+'#block/'+r.anchor.height,'#'+r.anchor.height+' ↗')));
  if(r.inputTokens)box.append(line('Tokens',create('span','',r.inputTokens+' in'+(done?' · '+r.tokens+' out':''))));
  if(done){
    box.append(line('Receipt',hashLink(r.root)));
    if(r.queued)box.append(line('Inclusion',link(explorer+'qwen/#receipt/'+r.root,'Check on ARQ ↗')));
    if(r.elapsed)box.append(line('Execution',create('span','',r.elapsed.toFixed(1)+' s')));
    const btn=create('button','viewAll','View signed receipt ↗');btn.onclick=()=>openProof(r);box.append(btn);
  }
}
export function sources(refs){
  const el=create('div','sources');
  for(const [name,url] of refs||[]){
    if(/^https:\/\/(?:[a-z0-9-]+\.)?(?:arq\.fyi|gh0st\.fyi|github\.com)\//.test(url))
      el.append(link(url,name+' ↗'));
  }
  return el;
}
