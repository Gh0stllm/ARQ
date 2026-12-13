import {amount, readWindow, transactionCount} from './monitor.mjs';

import {setTarget, showBlock, aiSignal} from './motion.js';

const $ = id => document.getElementById(id);
const scope = document.querySelector('.scope');
const time = new Intl.DateTimeFormat(undefined, {hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
let blocks = [], tableHeight = null, paused = false;
let timer, clock, animation, pending, failures = 0, generation = 0;

async function rpc(path, signal) {
  const response = await fetch('/v1' + path, {cache:'no-store', credentials:'omit', signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000)});
  if (!response.ok) throw Object.assign(Error('RPC unavailable'), {status:response.status});
  return response.json();
}
function node(tag, text, cls) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function link(path, label) {const a=node('a',label); a.href='#'+path; return a;}
function setConnection(state) {
  const label = {live:'Live',reconnecting:'Reconnecting',connecting:'Connecting'}[state];
  if ($('connection').textContent !== label) $('connection').textContent=label;
  document.body.dataset.link=$('connection').dataset.state=state;
  if (!blocks.length) $('empty-feed').textContent=state==='reconnecting'?'RPC unavailable. Retrying…':'Waiting for confirmed blocks…';
}
function timestamp(block) {return Number.isFinite(block?.proposed_at_unix) ? block.proposed_at_unix : null;}
function updateClock() {
  const at=timestamp(blocks.at(-1));
  const elapsed=at===null ? '—' : `${Math.max(0,Math.floor(Date.now()/1000-at))} s`;
  if ($('elapsed').textContent!==elapsed) $('elapsed').textContent=elapsed;
}
const count=transactionCount;
// Fixed dot cells trace the block edges. Only a nonempty block lights the core.
function glyph(active) {
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox','0 0 48 32');svg.setAttribute('aria-hidden','true');
  for (let y=0;y<7;y++) for (let x=0;x<11;x++) {
    const edge=(y===0||y===6) ? x>=2&&x<=8 : (y===1||y===5) ? x===1||x===9 : x===0||x===10;
    const core=active && Math.abs(x-5)+Math.abs(y-3)<=3;
    if(!edge&&!core)continue;
    const dot=document.createElementNS(ns,'circle');dot.setAttribute('cx',4+x*4);dot.setAttribute('cy',4+y*4);dot.setAttribute('r',core?1.55:1.25);dot.setAttribute('fill','currentColor');svg.append(dot);
  }
  return svg;
}
function makeTile(b) {
  const n=count(b),tile=link('block/'+b.height,'');tile.className='tile'+(n?' has-tx':'');tile.dataset.height=b.height;
  tile.setAttribute('aria-label',`Block ${b.height}, ${n===null?'transaction count not reported':`${n} ${n===1?'transaction':'transactions'}`}`);
  tile.append(glyph(n),node('span',String(b.height),'tile-h'),node('span',n===null?'— tx':n+' tx','tx-count'));
  return tile;
}
function renderStrip(arrived) {
  const shown=blocks.slice(-12),strip=$('strip');
  const wanted=new Set(shown.map(b=>String(b.height)));
  for (const tile of [...strip.children]) if (!wanted.has(tile.dataset.height)) tile.remove();
  for (const b of shown) {
    let tile=strip.querySelector(`[data-height="${b.height}"]`);
    if(!tile) {tile=makeTile(b);strip.append(tile);}
    tile.classList.toggle('tip',b===shown.at(-1));
  }
  scope.classList.remove('arrival');clearTimeout(animation);
  if(arrived) {void scope.offsetWidth;scope.classList.add('arrival');animation=setTimeout(()=>scope.classList.remove('arrival'),600);}
}
function cell(value) {const td=node('td');td.append(value);return td;}
function renderRows() {
  const rows=$('rows'), shown=blocks.slice(-25).reverse();
  const keep=new Set(shown.map(b=>String(b.height)));
  for(const tr of [...rows.children]) if(!keep.has(tr.dataset.height))tr.remove();
  for(const b of [...shown].reverse()) {
    if(rows.querySelector(`[data-height="${b.height}"]`))continue;
    const prev=blocks[blocks.indexOf(b)-1], at=timestamp(b),before=timestamp(prev),n=count(b);
    const tr=node('tr');tr.dataset.height=b.height;
    const stamp=node('time',at===null?'—':time.format(at*1000));
    if(at!==null){stamp.dateTime=new Date(at*1000).toISOString();stamp.title=new Date(at*1000).toLocaleString();}
    const delta=at!==null&&before!==null ? (at-before).toFixed(1)+' s':'—';
    const action=b.qwen ? link('block/'+b.height,'Qwen proof · '+n+' tx') :
      b.action==='gpt2-inference' ? link('block/'+b.height,'GPT-2 inference') : b.tx && /^[a-f0-9]{64}$/.test(b.tx) ? link('tx/'+b.tx,b.action || 'Transaction') : (b.action==='empty'?'Empty block':b.action || '—');
    const a=link('block/'+b.height,'#'+b.height); a.setAttribute('aria-label','Block '+b.height);
    tr.append(cell(a),cell(stamp),cell(delta),cell(node('span',String(n??'—'),'count'+(n?' active':''))),cell(action),cell(amount(b.fee,b.fee_asset || (b.action==='transfer-batch'?'ARQ':'wGH0ST'))));
    rows.prepend(tr);
  }
  tableHeight=blocks.at(-1)?.height ?? null;
  $('empty-feed').hidden=shown.length>0;
}
let proofHeight=0;
function latestProof(height,hash){
  if(!Number.isSafeInteger(height)||height<=proofHeight||!/^[a-f0-9]{64}$/.test(hash))return;
  proofHeight=height;
  for(const a of document.querySelectorAll('.last-qwen')){
    a.hidden=false;a.href='/qwen/#receipt/'+hash;a.textContent='Latest proof · #'+height+' ↗';
  }
}
fetch('/v1/qwen/latest',{cache:'no-store'}).then(r=>r.ok?r.json():null)
  .then(r=>{if(r)latestProof(r.height,r.receipt)}).catch(()=>{});
function pauseControl() {
  const diff=(blocks.at(-1)?.height ?? 0)-(tableHeight ?? 0);
  $('pause').disabled=!blocks.length;$('pause').setAttribute('aria-pressed',String(paused));
  $('pause-label').textContent=!paused?'Pause feed':diff>0?`Show ${diff} new block${diff===1?'':'s'}`:'Resume feed';
}
$('pause').addEventListener('click',()=>{paused=!paused;if(!paused)renderRows();pauseControl();});
async function poll(epoch) {
  if(document.hidden || epoch!==generation)return;
  const controller=new AbortController();pending=controller;
  try {
    const get=path=>rpc(path,controller.signal), status=await get('/status');
    const next=await readWindow(get,blocks,status.height);
    if(epoch!==generation || document.hidden)return;
    const old=blocks.at(-1)?.height;blocks=next;
    const tip=blocks.at(-1);
    aiSignal(status.pending_ai,tip);
    if(tip?.qwen?.receipts?.length)latestProof(tip.height,tip.qwen.receipts[0]);
    if(Number.isFinite(status.idle_block_target_seconds) && status.idle_block_target_seconds>0){
      $('target').textContent=status.idle_block_target_seconds+' s';setTarget(status.idle_block_target_seconds);
    }
    if(tip && old!==tip.height) {
      window.dispatchEvent(new CustomEvent('arq-blocks',{detail:blocks}));
      $('tip').textContent=String(tip.height);$('tip').href='#block/'+tip.height;
      showBlock(tip,old!=null);renderStrip(old!=null);if(!paused)renderRows();pauseControl();updateClock();
    }

    setConnection('live');failures=0;
  } catch {
    if(epoch!==generation)return;
    aiSignal(null,null);failures++;setConnection('reconnecting');
  } finally {
    if(epoch===generation&&!document.hidden)timer=setTimeout(()=>poll(epoch),Math.min(30000,1000*2**Math.min(failures,5)));
    if(pending===controller)pending=null;
  }
}
function restart() {
  generation++;clearTimeout(timer);clearInterval(clock);pending?.abort();
  if(!document.hidden){updateClock();clock=setInterval(updateClock,250);poll(generation);}
}
document.addEventListener('visibilitychange',restart);
window.addEventListener('online',restart);
window.addEventListener('pageshow',event=>{if(event.persisted)restart();});

let lookup;
const input=$('search-input'),message=$('search-message');
function searchReset(){lookup?.abort();lookup=null;message.hidden=true;}
input.addEventListener('input',searchReset);
window.addEventListener('hashchange',event=>{
  // A hashchange from a previous search can be delivered after the next submission.
  if(lookup && event.newURL === lookup.startURL && event.newURL===location.href)return;
  searchReset();
});
$('search-form').addEventListener('submit',async event=>{
  event.preventDefault();searchReset();const query=input.value.trim();
  const notice=text=>{message.textContent=text;message.hidden=false;};
  if(/^[1-9]\d{0,14}$/.test(query)){location.hash='block/'+query;return;}
  if(/^0x(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(query)){location.hash='evm/'+query;return;}
  if(!/^[0-9a-f]{64}$/.test(query)){notice('Enter a block height, a native ID, or a 0x EVM address or hash.');return;}
  const controller=new AbortController();controller.startURL=location.href;lookup=controller;notice('Looking up identifier…');
  let type='tx';
  try{await rpc('/transactions/'+query,controller.signal);}
  catch(error){if(controller.signal.aborted)return;if(error.status!==404){notice('Lookup unavailable. Please try again.');return;}type='address';}
  if(!controller.signal.aborted){message.hidden=true;location.hash=type+'/'+query;}
});
restart();
