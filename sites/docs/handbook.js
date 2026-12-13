const models={
 assets:{title:'Asset routing',tabs:['wGH0ST','GH0ST','ARQ'],rows:[
 ['ARQ ledger','wGH0ST','Wrapped balance','Pay fees in wGH0ST','GH0ST locked in the enrolled Robinhood escrow backs the wrapped units. One wGH0ST has nine decimal places.'],
 ['Robinhood','GH0ST','ERC-20 token','Pay network gas in ETH','The lockbox takes GH0ST on Robinhood. One whole token has 18 decimal places. Bridge deposits must convert exactly to nine decimals on ARQ.'],
 ['ARQ ledger','ARQ','Native balance','Pay fees in ARQ','ARQ was allocated at genesis. The native balance pays for native transfers, key rotation and WASM execution.']]},
 bridge:{title:'Bridge route',tabs:['Deposit','Return','Reserve advance'],rows:[
 ['Robinhood','Lock GH0ST','Verify receipt','Credit wGH0ST','Follow the lock event to the designated ten-successor anchor. The deposit ID can be credited once on ARQ.'],
 ['ARQ','Burn wGH0ST','Verify burn','Release GH0ST','The signed burn binds the escrow, amount and exact Robinhood return address. Verify the release receipt at that address.'],
 ['ARQ','Certified burn','Operator advance','Reserve reimbursed','The operator can pay from the funded reserve before escrow settlement. A matching verified release repays the reserve.']]},
 payment:{title:'Payment lifecycle',tabs:['Prepare','Sign','Submit','Verify'],rows:[
 ['Wallet','Recipient','Amount','Fee ceiling','Check the native address and the asset. Read the balance and next nonce from the native RPC.'],
 ['Wallet','Chain ID','Signed envelope','Transaction ID','The wallet signs the canonical transaction locally. The signature binds the recipient, amount, nonce and expiry.'],
 ['Network','Admission','Execute','Commit','The node checks the envelope and available funds. Look up the same transaction ID if a submission times out.'],
 ['Evidence','Receipt','Validator votes','Payment verified','Compare the recipient, amount and execution result with the intended payment. Verify the signed block against the pinned roster.']]},
 life:{title:'Inside a block',tabs:['Propose','Execute','Certify','Inspect'],rows:[
 ['Proposer','Parent root','Candidate body','Proposed block','The candidate references the previous committed state. A five-second target sets the producer cadence.'],
 ['Validators','Check inputs','Apply actions','Compute root','Each validator executes the candidate against its own state and computes the resulting root.'],
 ['Consensus','Precommit','Category 5 votes','Certificate','Distinct enrolled seats sign the same statement. Both signature checks must pass for each Category 5 vote counted.'],
 ['Explorer','Archive','Index receipts','Public RPC','Open a height to inspect the block and retrieve its certificate. The index presents a projection of the committed ledger.']]},
 supply:{title:'Genesis allocation',tabs:['Treasury','Validator wallets','Total supply'],rows:[
 ['Genesis','100M ARQ','99.6%','99,600,000 ARQ','The treasury received 99,600,000 native ARQ at genesis.'],
 ['Genesis','4 wallets','100,000 each','400,000 ARQ','Each validator operating wallet received 100,000 ARQ. Voting keys and spending keys have separate roles.'],
 ['Genesis','Treasury','Operating wallets','100,000,000 ARQ','The two allocations sum to the native genesis supply. Bridging GH0ST credits a separate wrapped balance.']]}}
const el=(tag,text,cls)=>Object.assign(document.createElement(tag),{textContent:text||'',className:cls||''});
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let paused=reduced.matches||localStorage.getItem('arq-doc-motion')==='off';
import {illustrate} from './book.js'
const animation=illustrate(document.querySelector('#book'))
function setMotion(){
 document.documentElement.classList.toggle('still',paused)
 const b=document.querySelector('#motion')
 b.title=paused?'Resume motion':'Pause motion'
 b.setAttribute('aria-label',b.title)
 b.setAttribute('aria-pressed',String(paused))
 animation(paused)
}
document.querySelector('#motion').onclick=()=>{paused=!paused;localStorage.setItem('arq-doc-motion',paused?'off':'on');setMotion()}
reduced.addEventListener('change',()=>{paused=reduced.matches||localStorage.getItem('arq-doc-motion')==='off';setMotion()})
setMotion()
for(const fig of document.querySelectorAll('.instrument')){
 const id=fig.dataset.model,quorum=id==='quorum',m=models[id],label=quorum?'Signature threshold':m.title;
 const top=el('div','','instrument-top'),title=el('h3',label),indicator=el('span','Interactive model','model-label');
 top.append(title,indicator);const controls=el('div','','switches');controls.setAttribute('role','group');controls.setAttribute('aria-label',label);
 const screen=el('div','','screen'),head=el('div','','screen-head'),nodes=el('div','','nodes'),explain=el('figcaption');
 const desc=el('span'),state=el('strong');head.append(desc,state);screen.append(head,nodes);fig.append(top,controls,screen,explain);
 let index=0;const seats=new Set([0,1,2]);const buttons=(quorum?['Seat 0','Seat 1','Seat 2','Seat 3']:m.tabs).map((t,i)=>{const b=el('button',t);b.type='button';controls.append(b);b.onclick=()=>{if(quorum){seats.has(i)?seats.delete(i):seats.add(i)}else index=i;render()};return b});
 function render(){const row=quorum?null:m.rows[index];desc.textContent=quorum?'CATEGORY 5 · EXAMPLE':row[0];
 state.textContent=quorum?(seats.size>=3?'Quorum reached':'Below quorum'):m.tabs[index];nodes.replaceChildren();
 const labels=quorum?['V0','V1','V2','V3']:row.slice(1,4);
 labels.forEach((l,i)=>{const item=el('div','','node'+(quorum&&!seats.has(i)?' vacant':''));item.style.setProperty('--delay',i*100+'ms');item.append(el('i','','optic'),el('b',l));if(quorum)item.append(el('small',seats.has(i)?'Signed':'Absent'));nodes.append(item)});
 screen.querySelector('.special')?.remove();
 const extra=el('div','','special');
 if(id==='supply'){extra.classList.add('allocation');const ring=el('i');ring.style.setProperty('--share',[99.6,.4,100][index]+'%');extra.append(ring,el('span',['99.6% of genesis','0.4% of genesis','100% of genesis'][index]));}
 if(id==='assets'){const power=index===1?18:9;const label=el('label','Convert '+m.tabs[index]+' to base units ');const input=el('input');input.type='text';input.inputMode='decimal';input.value='1';const output=el('output');
 const update=()=>{const [n='',f='']=input.value.split('.');output.value=/^\d+(?:\.\d*)?$/.test(input.value)&&f.length<=power&&input.value.length<55?(BigInt(n)*10n**BigInt(power)+BigInt(f.padEnd(power,'0'))).toString()+' units':'Enter up to '+power+' decimal places';};label.append(input);input.oninput=update;update();extra.append(label,output);}
 if(id==='quorum'){extra.classList.add('crypto');extra.append(el('span','ML-DSA-87'),el('b','+'),el('span','SLH-DSA-SHAKE-256s'),el('strong',seats.size+' / 4')); }
 if(id==='bridge'){extra.classList.add('bridge-track');extra.append(el('span',index===0?'RH':'ARQ'),el('i'),el('span',index===0?'ARQ':'RH'));}
 if(id==='life'){extra.classList.add('layers');for(let n=0;n<4;n++){const layer=el('i');layer.classList.toggle('complete',n<=index);extra.append(layer)}extra.append(el('span',(index+1)+' / 4 stages'));}
 if(id==='payment'){extra.classList.add('ticket');extra.append(el('span',['Unsigned transaction','Local signing key','Signed envelope','Block certificate'][index]),el('b',['Review','Authorize','Broadcast','Verify'][index]));}
 screen.append(extra);
 buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(quorum?seats.has(i):index===i)));
 explain.textContent=quorum?seats.size+' of 4 example seats signed. A Category 5 quorum needs three distinct seats, each with valid ML-DSA-87 and SLH-DSA-SHAKE-256s signatures. The legacy precommit quorum is also required.':row[4];
 }explain.setAttribute('aria-live','polite');render()
}
const chapters=[...document.querySelectorAll('.handbook>section')];
const nav=[...document.querySelectorAll('.rail ol a')];
function current(id){for(const a of nav){if(a.hash==='#'+id)a.setAttribute('aria-current','location');else a.removeAttribute('aria-current')}}

const rail=document.querySelector('#contents'),toggle=document.querySelector('#chapters')
const progress=document.querySelector('#progress')
const open=show=>{rail.classList.toggle('open',show);toggle.setAttribute('aria-expanded',String(show))}
toggle.onclick=()=>{if(rail.classList.contains('open'))toggle.focus();open(!rail.classList.contains('open'));if(rail.classList.contains('open')){const link=rail.querySelector('[aria-current]')||nav[0];link.focus({preventScroll:true});rail.querySelector('nav').scrollTop=Math.max(0,link.offsetTop-120)}}
document.addEventListener('click',e=>{if(rail.classList.contains('open')&&!toggle.contains(e.target))open(false)})
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&rail.classList.contains('open')){open(false);toggle.focus()}
 if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.target.matches('input,textarea,[contenteditable]')){e.preventDefault();open(false);input.focus({preventScroll:scrollY>input.offsetHeight+document.querySelector('.hero').offsetHeight})}
})
const watch=new IntersectionObserver(items=>{for(const entry of items)entry.target.classList.toggle('in-view',entry.isIntersecting)})
chapters.forEach((s,i)=>{
 const marker=el('div','Chapter '+String(i+1).padStart(2,'0'),'marker')
 s.prepend(marker)
 const title=s.querySelector('h2')
 const link=el('a','#','anchor');link.href='#'+s.id;link.setAttribute('aria-label','Link to '+title.textContent);title.append(link)
 if(nav[i+1]){
  const next=el('a','Next chapter','next');next.href=nav[i+1].hash
  next.append(el('strong',nav[i+1].textContent+'  →'));s.append(next)
 }
 watch.observe(s)
})
let active
function read(){
 const id=(chapters.filter(s=>s.getBoundingClientRect().top<Math.max(132,innerHeight*.28)).pop()||chapters[0]).id
 if(id!==active){active=id;current(id)}
 progress.style.transform='scaleX('+scrollY/Math.max(1,document.documentElement.scrollHeight-innerHeight)+')'
}
addEventListener('scroll',read,{passive:true});addEventListener('resize',read);read()
const input=document.querySelector('#find-chapter'),results=el('div','','results');results.hidden=true;input.parentElement.append(results);
input.addEventListener('input',()=>{const q=input.value.trim().toLowerCase();results.replaceChildren();results.hidden=!q;if(!q)return;
 for(const s of chapters.filter(s=>s.innerText.toLowerCase().includes(q))){const a=el('a',s.querySelector('h2').firstChild.textContent);a.href='#'+s.id;a.onclick=()=>{input.value='';results.hidden=true};results.append(a)}
 if(!results.children.length)results.textContent='No matching chapters';});
input.addEventListener('keydown',e=>{
 if(e.key==='Escape'){input.value='';results.hidden=true}
 if(e.key==='Enter'&&!results.hidden)results.querySelector('a')?.click()
 if(e.key==='ArrowDown'&&!results.hidden){e.preventDefault();results.querySelector('a')?.focus()}
})
results.addEventListener('keydown',e=>{
 if(e.key==='Escape'){results.hidden=true;input.focus()}
 if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();(e.key==='ArrowUp'?e.target.previousElementSibling||input:e.target.nextElementSibling)?.focus()}
})
input.parentElement.addEventListener('focusout',e=>{if(!input.parentElement.contains(e.relatedTarget))results.hidden=true})

document.addEventListener('click',e=>{if(!input.parentElement.contains(e.target))results.hidden=true});
for(const pre of document.querySelectorAll('pre')){const b=el('button','Copy','copy');pre.before(b);b.onclick=async()=>{try{await navigator.clipboard.writeText(pre.textContent);b.textContent='Copied'}catch{b.textContent='Select code to copy'}setTimeout(()=>b.textContent='Copy',1800)}}
