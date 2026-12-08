
const API='/v1';
const DEC=9n;
const SCALE=10n**DEC;
let tipHeight=null,pollTimer=null,beforeCursor=null;

function fmt(raw){
  if(raw===undefined||raw===null)return'—';
  let n=BigInt(raw);
  let neg=n<0n;if(neg)n=-n;
  let whole=n/SCALE,frac=n%SCALE;
  let f=frac.toString().padStart(Number(DEC),'0').replace(/0+$/,'');
  return(neg?'-':'')+(f?`${whole}.${f}`:`${whole}`)+' ARQ';
}

async function apiFetch(path){
  const r=await fetch(API+path);
  if(!r.ok){const e=new Error(r.statusText);e.status=r.status;throw e;}
  return r.json();
}

function el(tag,cls,text){
  const e=document.createElement(tag);
  if(cls)e.className=cls;
  if(text!==undefined)e.textContent=text;
  return e;
}

function hashLink(hash,type){
  const a=document.createElement('a');
  a.textContent=hash;
  a.href='#'+type+'/'+hash;
  a.addEventListener('click',e=>{e.preventDefault();navigate(type+'/'+hash);});
  return a;
}

function blockLink(h){
  const a=document.createElement('a');
  a.textContent=h;
  a.href='#block/'+h;
  a.addEventListener('click',e=>{e.preventDefault();navigate('block/'+h);});
  return a;
}

function setDot(state){
  const d=document.getElementById('status-dot');
  d.className=state==='live'?'live':state==='dead'?'dead':'';
}

function setTip(msg){document.getElementById('tip-text').textContent=msg;}

async function pollTip(){
  try{
    const s=await apiFetch('/status');
    tipHeight=s.height;
    setDot('live');setTip(`Block #${s.height} • ${s.symbol}`);
    const v=document.getElementById('view');
    if(v.dataset.view==='blocks'&&beforeCursor===null)loadBlocks(null,true);
  }catch(e){setDot('dead');setTip('offline');}
  pollTimer=setTimeout(pollTip,5000);
}

function showMsg(msg,isErr){
  const v=document.getElementById('view');
  v.innerHTML='';v.dataset.view='msg';
  const d=el('div','msg');d.textContent=msg;
  if(isErr)d.style.color='var(--err)';
  v.appendChild(d);
}

function makeCard(title,extra){
  const c=el('div','card');
  const h=el('div','card-head');
  h.textContent=title;
  if(extra){const s=el('span');s.appendChild(extra);h.appendChild(s);}
  const b=el('div','card-body');
  c.appendChild(h);c.appendChild(b);
  return{card:c,body:b};
}

function kvRow(body,k,val,isNode){
  const kv=body._kv||(body._kv=el('div','kv'),body.appendChild(body._kv),body._kv);
  const ke=el('div','k',k);
  const ve=el('div','v');
  if(isNode)ve.appendChild(val);else ve.textContent=val;
  kv.appendChild(ke);kv.appendChild(ve);
}

function blockRow(block,tbody){
  const tr=el('tr');
  function td(node,isNode){const c=el('td');if(isNode)c.appendChild(node);else c.textContent=node??'—';return c;}
  tr.appendChild(td(blockLink(block.height),true));
  tr.appendChild(block.tx ? td(hashLink(block.tx,'tx'),true) : td('Empty block'));
  const abad=el('span',block.success===false?'badge badge-err':'badge badge-ok',block.success===false?'FAIL':'OK');
  tr.appendChild(td(abad,true));
  if(block.sender){const a=el('span','muted');a.appendChild(hashLink(block.sender,'account'));tr.appendChild(td(a,true));}
  else tr.appendChild(td('—'));
  if(block.recipient){const a=el('span');a.appendChild(hashLink(block.recipient,'account'));tr.appendChild(td(a,true));}
  else tr.appendChild(td('—'));
  tr.appendChild(td(fmt(block.amount)));
  tbody.appendChild(tr);
}

async function loadBlocks(before,silent){
  const v=document.getElementById('view');
  if(!silent){v.innerHTML='';v.dataset.view='blocks';showMsg('Loading…');}
  try{
    const q=before!=null?`?limit=25&before=${before}`:'?limit=25';
    const data=await apiFetch('/blocks'+q);
    beforeCursor=before;
    v.innerHTML='';v.dataset.view='blocks';
    const{card,body}=makeCard('LATEST BLOCKS');
    const tbl=el('table');
    const thead=el('thead');
    const hr=el('tr');
    ['HEIGHT','TRANSACTION','STATUS','SENDER','RECIPIENT','AMOUNT'].forEach(h=>hr.appendChild(el('th',null,h)));
    thead.appendChild(hr);tbl.appendChild(thead);
    const tbody=el('tbody');
    (data.blocks||[]).forEach(b=>blockRow(b,tbody));
    tbl.appendChild(tbody);body.appendChild(tbl);
    const pg=el('div','pagination');
    const newer=el('button',null,'◀ NEWER');
    newer.disabled=before===null||before===undefined;
    newer.addEventListener('click',()=>loadBlocks(null));
    const minH=(data.blocks||[]).reduce((m,b)=>Math.min(m,b.height),Infinity);
    const older=el('button',null,'OLDER ▶');
    older.disabled=!data.blocks||data.blocks.length<25;
    older.addEventListener('click',()=>loadBlocks(minH));
    pg.appendChild(newer);pg.appendChild(older);
    card.appendChild(pg);v.appendChild(card);
  }catch(e){showMsg('Failed to load blocks. '+e.message,true);}
}

async function loadTx(hash){
  const v=document.getElementById('view');
  v.innerHTML='';v.dataset.view='tx';
  showMsg('Loading transaction…');
  try{
    const tx=await apiFetch('/transactions/'+hash);
    v.innerHTML='';
    const back=el('div','back');const ba=el('a',null,'← Latest Blocks');ba.href='#';ba.addEventListener('click',e=>{e.preventDefault();navigate('');});
    back.appendChild(ba);v.appendChild(back);
    const{card,body}=makeCard('TRANSACTION');
    kvRow(body,'Hash',hash);
    kvRow(body,'Block',tx.height,false);
    kvRow(body,'Action',tx.action||'—');
    if(tx.sender){const n=hashLink(tx.sender,'account');kvRow(body,'Sender',n,true);}
    if(tx.recipient){const n=hashLink(tx.recipient,'account');kvRow(body,'Recipient',n,true);}
    kvRow(body,'Amount',fmt(tx.amount));
    kvRow(body,'Fee',fmt(tx.fee));
    kvRow(body,'Votes',tx.votes??'—');
    const sb=el('span',tx.success===false?'badge badge-err':'badge badge-ok',tx.success===false?'FAIL':'OK');
    kvRow(body,'Status',sb,true);
    if(tx.root)kvRow(body,'Root',tx.root);
    v.appendChild(card);
  }catch(e){showMsg('Transaction not found: '+hash,true);}
}

async function loadAccount(addr){
  const v=document.getElementById('view');
  v.innerHTML='';v.dataset.view='account';
  showMsg('Loading account…');
  try{
    const ac=await apiFetch('/accounts/'+addr);
    v.innerHTML='';
    const back=el('div','back');const ba=el('a',null,'← Latest Blocks');ba.href='#';ba.addEventListener('click',e=>{e.preventDefault();navigate('');});
    back.appendChild(ba);v.appendChild(back);
    const{card,body}=makeCard('ACCOUNT');
    kvRow(body,'Address',ac.address||addr);
    kvRow(body,'Balance',fmt(ac.balance));
    kvRow(body,'Nonce',ac.nonce??'—');
    kvRow(body,'Registered',ac.registered?'Yes':'No');
    if(ac.height!==undefined)kvRow(body,'At Block',ac.height);
    v.appendChild(card);
  }catch(e){showMsg('Account not found: '+addr,true);}
}

async function loadBlock(height){
  const v=document.getElementById('view');
  v.innerHTML='';v.dataset.view='blockdetail';
  showMsg('Loading block…');
  try{
    const b=await apiFetch('/blocks/'+height);
    v.innerHTML='';
    const back=el('div','back');const ba=el('a',null,'← Latest Blocks');ba.href='#';ba.addEventListener('click',e=>{e.preventDefault();navigate('');});
    back.appendChild(ba);v.appendChild(back);
    const{card,body}=makeCard('BLOCK #'+height);
    kvRow(body,'Height',b.height??height);
    kvRow(body,'Root',b.root||'—'); if(b.tx)kvRow(body,'Transaction',hashLink(b.tx,'tx'),true);
    else kvRow(body,'Transactions','0');
    if(b.seats)kvRow(body,'Category 5 voters',b.seats.join(', '));
    kvRow(body,'Action',b.action||'—');
    if(b.sender){const n=hashLink(b.sender,'account');kvRow(body,'Sender',n,true);}
    if(b.recipient){const n=hashLink(b.recipient,'account');kvRow(body,'Recipient',n,true);}
    kvRow(body,'Amount',fmt(b.amount));
    kvRow(body,'Fee',fmt(b.fee));
    kvRow(body,'Votes',b.votes??'—');
    const sb=el('span',b.success===false?'badge badge-err':'badge badge-ok',b.success===false?'FAIL':'OK');
    kvRow(body,'Status',sb,true);
    v.appendChild(card);
  }catch(e){showMsg('Block not found: '+height,true);}
}

async function searchAmbiguous(q){
  try { await apiFetch('/transactions/'+q); navigate('tx/'+q); }
  catch(e){ if(e.status===404)navigate('account/'+q);else showMsg('Lookup unavailable. Please retry.',true); }
}
function isHex64(s){return/^[0-9a-fA-F]{64}$/.test(s);}
function isHex(s){return/^[0-9a-fA-F]+$/.test(s);}

function navigate(path){
  if(!path||path===''){window.location.hash='';loadBlocks(null);return;}
  if(window.location.hash.slice(1)===path)route(path);else window.location.hash=path;
}

function route(path){
  if(!path){loadBlocks(null);return;}
  const parts=path.split('/');
  const type=parts[0],val=parts.slice(1).join('/');
  if(type==='tx'){
    if(!isHex64(val)){showMsg('Invalid transaction hash.',true);return;}
    loadTx(val);
  }else if(type==='account'){
    if(!isHex64(val)){showMsg('Invalid account address.',true);return;}
    loadAccount(val);
  }else if(type==='block'){
    const n=parseInt(val,10);
    if(isNaN(n)||n<0){showMsg('Invalid block height.',true);return;}
    loadBlock(n);
  }else{showMsg('Unknown route.',true);}
}

document.getElementById('search-form').addEventListener('submit',e=>{
  e.preventDefault();
  const q=document.getElementById('search-input').value.trim().toLowerCase();
  if(!q)return;
  const n=parseInt(q,10);
  if(!isNaN(n)&&String(n)===q&&n>=0){navigate('block/'+n);return;}
  if(isHex64(q)){searchAmbiguous(q);return;}

  showMsg('Enter a valid block height, 64-char tx hash, or account address.',true);
});

window.addEventListener('hashchange',()=>{
  const h=window.location.hash.replace(/^#/,'');
  if(h)route(h);else loadBlocks(null);
});

(function init(){
  const h=window.location.hash.replace(/^#/,'');
  if(h)route(h);else loadBlocks(null);
  pollTip();
})();
