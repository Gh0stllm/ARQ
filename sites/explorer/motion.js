import {createLattice} from './lattice.js';
import {amount, automatedLabel, payloadRecords, recordedSeats, transactionCount} from './monitor.mjs';

const $=id=>document.getElementById(id);
const canvas=$('lattice'), draw=createLattice(canvas), toggle=$('motion-toggle');
const payload=$('payload-content'), hold=$('payload-hold');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const clamp=x=>Math.max(0,Math.min(1,x));
const ease=x=>x*x*(3-2*x);
const seats=Array.from({length:4},(_,i)=>{
  const el=document.createElement('span');el.className='seat-light';el.textContent='V'+i;
  $('seat-lights').append(el);return el;
});
let off=reduced.matches, target=5000, frame=0, payloadTimer=0, visible=true;
let formation=null, arrival=null, latest=null, displayed=null, readingUntil=0, ready=null;
const minReadingTime=4000;
let pendingAI=null;
function workload(b){return b?.qwen?'qwen':b?.action==='gpt2-inference'?'gpt2':null}
function labelAI(kind,height,final){
  const el=$('ai-signal');
  if(!el)return;
  el.hidden=!kind;
  el.dataset.kind=kind||'';
  const text=kind?(kind==='qwen'?'Qwen proof':'GPT-2 inference')+' · #'+height+(final?' · Confirmed':' · Voting'):'';
  if(el.textContent!==text)el.textContent=text;
}
export function aiSignal(event,tip){
  const next=tip && event?.height===tip.height+1 && ['qwen','gpt2'].includes(event?.kind)?event:null;
  if(next?.height!==pendingAI?.height || next?.kind!==pendingAI?.kind){
    pendingAI=next;
    refresh();
  }
}

function element(tag,text,cls){
  const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;
}
function diskAmount(value,asset){return amount(value,asset)==='—'?'Not reported':amount(value,asset);}
function updatePayload(){
  clearTimeout(payloadTimer);
  if(!ready || hold.checked || payload.contains(document.activeElement) || document.hidden)return;
  const wait=readingUntil-performance.now();
  if(wait>0){payloadTimer=setTimeout(updatePayload,wait);return;}
  const block=ready;ready=null;displayed=block;readingUntil=performance.now()+minReadingTime;
  const records=payloadRecords(block), count=transactionCount(block);
  const blockLink=element('a',`Block #${block.height}`);blockLink.href=`#block/${block.height}`;
  const meta=element('p',null,'payload-meta');
  meta.append(blockLink,` · ${count===null?'Transaction count not reported':`${count} transaction${count===1?'':'s'}`} · Fee: ${diskAmount(block.fee,block.fee_asset||'wGH0ST')}`);
  if(workload(block)){
    const a=element('a',block.qwen?'Qwen · '+block.qwen.count+' receipt'+(block.qwen.count===1?'':'s')+' ↗':'GPT-2 · Inspect run ↗');
    a.href=block.qwen?'#block/'+block.height:'#ai/runs/'+block.height;meta.append(' · ',a);
  }
  payload.replaceChildren(meta);hold.disabled=false;
  if(records.length){
    const list=element('ul',null,'payload-list');
    for(const record of records){
      const row=element('li',null,'payload-row');
      const a=element('a',`${record.tx.slice(0,10)}…${record.tx.slice(-6)}`);
      a.href=`#tx/${record.tx}`;a.title=record.tx;a.setAttribute('aria-label',`Transaction ${record.tx}`);
      row.append(a,element('span',`Amount: ${diskAmount(record.amount,record.asset)}`),element('span',`Automated: ${automatedLabel(record)}`));
      list.append(row);
    }
    payload.append(list);
  }
  if(!records.length || (count!==null && records.length<count)){
    const note=count===0&&!records.length?'Empty block. No transactions were recorded.':!records.length?'No individual transaction records were reported.':'Some individual transaction records were not reported.';
    payload.append(element('p',note,'payload-note'));
  }
}
function showSeats(record,lit){
  const block=record.block;
  const vote=Number.isSafeInteger(block.votes)&&block.votes>=0?`${block.votes} reported vote${block.votes===1?'':'s'}`:'Vote count not reported';
  $('proof-line').textContent=`Block #${block.height} · ${vote}${block.profile==='ARQ_CAT5_BLOCK_V1'?' · Category 5':''}${record.seats.length?'':' · No signing seats reported'}`;
  lightSeats(record,lit);
}
function lightSeats(record,lit){
  seats.forEach((el,i)=>{
    const index=record.seats.indexOf(i), on=index>=0&&index<lit;
    el.classList.toggle('on',on);
    const label=`Seat ${i}: ${on?'recorded signer':index>=0?'recorded signer, light pending':'not listed as a signer'}`;
    el.title=label;el.setAttribute('aria-label',label);
  });
}
function finish(record){
  showSeats(record,record.seats.length);
  if(record.block!==displayed){ready=record.block;updatePayload();}
}
function tick(now){
  frame=0;
  const state=$('formation-state');
  if(arrival && (off || now>=arrival.end)){
    finish(arrival);formation=arrival.start;arrival=null;
  }
  if(arrival){
    const elapsed=now-arrival.start;
    const progress=arrival.from+(1-arrival.from)*ease(clamp(elapsed/arrival.settle));
    const land=ease(clamp((elapsed-arrival.settle)/360));
    const count=clamp((elapsed-arrival.signAt)/Math.max(1,arrival.seats.length*155));
    const lit=elapsed<arrival.signAt?0:Math.min(arrival.seats.length,1+Math.floor((elapsed-arrival.signAt)/155));
    const open=ease(clamp((elapsed-arrival.openAt)/360));
    if(lit!==arrival.lit){lightSeats(arrival,lit);arrival.lit=lit;}
    state.textContent=land<1?'Confirmed · landing':open>0?'Opening payload':count<1&&arrival.seats.length?'Showing recorded seats':'Block landed';
    const kind=workload(arrival.block);
    labelAI(kind,arrival.block.height,true);
    if(visible)draw({progress,land,open,time:now,kind});
  }else{
    const live=document.body.dataset.link==='live';
    const progress=formation===null?0:clamp((now-formation)/target);
    const label=!live?'Waiting for RPC':formation===null?'Waiting for a confirmed block':progress>=1?'Formed · awaiting RPC':'Forming the next cube';
    if(state.textContent!==label)state.textContent=label;
    const kind=live?pendingAI?.kind:null;
    labelAI(kind,pendingAI?.height,false);
    if(visible)draw({progress:off&&formation!==null?1:progress,time:off?0:kind?now:Math.min(now,(formation??now)+target),kind});
  }
  if(!off&&visible&&!document.hidden&&(arrival || (formation!==null && document.body.dataset.link==='live' && (pendingAI||now-formation<target))))frame=requestAnimationFrame(tick);
}
function refresh(){cancelAnimationFrame(frame);tick(performance.now());}
function mode(){
  document.body.classList.toggle('motion-off',off);toggle.textContent=off?'Resume motion':'Pause motion';
  toggle.setAttribute('aria-pressed',String(off));refresh();
}
toggle.onclick=()=>{off=!off;mode();};
reduced.addEventListener('change',()=>{off=reduced.matches;mode();});
new ResizeObserver(refresh).observe(canvas);
new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;refresh();}).observe(canvas);
new MutationObserver(refresh).observe(document.body,{attributes:true,attributeFilter:['data-link']});
document.addEventListener('visibilitychange',()=>{refresh();updatePayload();});
hold.addEventListener('change',updatePayload);
payload.addEventListener('focusout',()=>setTimeout(updatePayload,0));

export function setTarget(seconds){target=seconds*1000;}
export function showBlock(block,arrived){
  const now=performance.now();
  if(arrival){finish(arrival);formation=arrival.start;arrival=null;}
  const record={block,seats:recordedSeats(block)};
  latest=record;
  if(!arrived || off || !visible){finish(latest);formation=now;}
  else{
    const from=formation===null?0:clamp((now-formation)/target);
    const settle=from>=1?1:210;
    const signAt=settle+360, openAt=signAt+record.seats.length*155+90;
    arrival={...record,start:now,from,settle,signAt,openAt,end:now+openAt+360,lit:0};
    showSeats(arrival,0);
  }
  refresh();
}
mode();
