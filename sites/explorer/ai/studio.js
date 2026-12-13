import {tokenizer} from './tokenizer.js';
import {field} from './field.js';
const $=id=>document.getElementById(id), show=(id,value)=>$(id).hidden=!value;
const text=(id,value)=>$(id).textContent=value;
const link=document.querySelector('.ai-link'), title=document.title;
const fingerprint='2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1';
let pulse,codec;
let replayTimer,run,routeKey,revision=0;
const heights=new Set([59260,61486]);
const clean=n=>Number.isSafeInteger(n)&&n>0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function endpoint(url){return fetch(url,{cache:'no-store',signal:AbortSignal.timeout(15000)}).then(r=>{if(!r.ok)throw Error();return r.json()})}
function route(){
  if(/^#ai\/?$/.test(location.hash)){
    location.replace('https://gpt2.arq.fyi/');
    return;
  }
  const match=/^#ai\/runs(?:\/(\d{1,14}))?\/?$/.exec(location.hash);
  show('ai',!!match);
  document.title=match?'GPT-2 runs · ARQ Explorer':title;
  clearInterval(replayTimer);revision++;
  if(!match){link.removeAttribute('aria-current');routeKey=null;return}
  link.setAttribute('aria-current','page');
  pulse??=field($('neural'),$('still'));
  show('runs',true);
  $('runs-link').setAttribute('aria-current','page');
  const height=match[1]?Number(match[1]):Math.max(...heights);
  if(clean(height))heights.add(height);
  listRuns(height);readRun(height);
  if(routeKey!==location.hash)window.scrollTo(0,0);
  routeKey=location.hash;
}
async function decoder(){
  if(codec)return codec;
  const r=await fetch('./ai/tokenizer.json',{signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error();
  const bytes=await r.arrayBuffer();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  if(hash!=='8414cab924d8b9b33013f0d221c5862f365ee9be39c5c2bfae8a5a9e970478a6')throw Error();
  codec=tokenizer(JSON.parse(new TextDecoder().decode(bytes)));
  return codec;
}
function scene(){
  text('scene-label','12 layers');text('scene-value','124,439,808 parameters');
}
function archive(){
  for(const [i,height] of [59184,59185,...Array.from({length:25},(_,i)=>59218+i)].entries()){
    const a=document.createElement('a'),mark=document.createElement('i');
    const amount=i===0?'Deploy model archive':i===1?'1 upload · 55,000 bytes':i===26?'18 uploads · 941,426 bytes':'96 uploads · 5,280,000 bytes';
    const label='#'+height+' / '+amount;
    a.id='part-'+height;a.href='#block/'+height;a.title=label;a.setAttribute('aria-label',label);
    a.style.animationDelay=i*19+'ms';
    mark.style.top=i===1?'74%':i===26?'59%':'5px';a.append(mark);
    a.onfocus=a.onmouseenter=()=>text('block-info',label);
    a.onblur=a.onmouseleave=()=>text('block-info','Select a block to inspect its transactions.');
    $('archive').append(a);
  }
  $('integrity').title=fingerprint;
}
function token(parent,id,value){
  const chip=document.createElement('span'),num=document.createElement('small');
  num.textContent=id;chip.textContent=value.replaceAll(' ','·').replaceAll('\n','↵')||'…';
  chip.append(num);$(parent).append(chip);
  if($(parent).children.length>10)$(parent).firstChild.remove();
  text('scene-label','Token / '+id);pulse();
}
function append(target,value){
  const piece=document.createElement('span');piece.textContent=value;$(target).append(piece);
}
function listRuns(height){
  $('run-choose').replaceChildren(...[...heights].sort((a,b)=>b-a).map(h=>new Option('#'+h,h,false,h===height)));
}
$('run-choose').onchange=()=>location.hash='ai/runs/'+$('run-choose').value;
function parseRun(b,height){
  const bad=()=>{throw Error('Invalid ARQ record')};
  if(b.chain!=='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'||
    b.height!==height||b.action!=='gpt2-inference'||!b.success||b.profile!=='ARQ_CAT5_BLOCK_V1'||
    b.recipient!==$('contract').hash.slice(9)||!/^([a-f0-9]{64})$/.test(b.tx)||
    !Array.isArray(b.seats)||new Set(b.seats.filter(i=>[0,1,2,3].includes(i))).size<3)bad();
  function payload(hex,tag){
    if(!/^(?:[0-9a-f]{2}){1,180}$/.test(hex))bad();
    const raw=Uint8Array.from(hex.match(/../g),v=>parseInt(v,16));
    if(new TextDecoder().decode(raw.slice(0,tag.length))!==tag)bad();
    return new DataView(raw.buffer,tag.length);
  }
  const q=payload(b.request,'ARQ_GPT2_RUN_V1'),r=payload(b.output,'ARQ_GPT2_OUTPUT_V1');
  const count=q.getUint8(0),length=q.getUint8(1);
  if(!count||count>4||!length||length+count>10||q.byteLength!==2+4*length||r.byteLength!==count*36)bad();
  const input=Array.from({length},(_,i)=>q.getUint32(2+4*i,true));
  const output=Array.from({length:count},(_,i)=>r.getUint32(36*i,true));
  if([...input,...output].some(x=>x>=50257))bad();
  return {...b,input,output};
}
async function readRun(height){
  const attempt=revision;run=null;scene();
  for(const id of ['run-prompt','run-answer','run-tokens','evidence'])text(id,'');
  $('replay').disabled=true;show('run-tx',false);
  $('run-block').href='#block/'+height;text('run-note','Checking mainnet record…');
  try{
    const b=parseRun(await endpoint('/v1/blocks/'+height),height);
    if(height===59260){
      const first=await endpoint('./ai/first.json');
      if(b.tx!==first.tx||b.result_commitment!==first.result_commitment||!same(b.input,first.tokens)||!same(b.output,first.generated_ids))throw Error();
    }
    if(attempt!==revision)return;
    const c=await decoder();
    if(attempt!==revision)return;
    run=b;
    const stream=new TextDecoder();
    displayRun({prompt:c.decode(b.input),answer:c.decode(b.output),
      pieces:b.output.map((id,i)=>stream.decode(c.bytes(id),{stream:i+1<b.output.length}))});
  }catch{if(attempt===revision)text('run-note','No matching confirmed inference was available. Try the block link or reload.')}
}
function displayRun(d){
  const record=run;
  text('run-prompt',d.prompt);text('run-answer',d.answer);text('run-tokens','');
  text('evidence',record.seats.length+' validator seats · Category 5 · '+(Number(record.fee)/1e9).toFixed(9)+' ARQ');
  text('run-note','Recorded output · '+record.output.length+(record.output.length===1?' token':' tokens')+' · Publisher call');
  show('run-tx',true);$('run-tx').href='#tx/'+record.tx;
  const add=i=>token('run-tokens',record.output[i],d.pieces[i]);
  record.output.forEach((_,i)=>add(i));text('scene-value','Block / '+record.height);
  $('replay').disabled=false;
  $('replay').onclick=()=>{
    clearInterval(replayTimer);text('run-tokens','');text('run-answer','');
    let i=0;
    replayTimer=setInterval(()=>{
      append('run-answer',d.pieces[i]);add(i++);
      if(i===record.output.length){clearInterval(replayTimer);text('run-answer',d.answer)}
    },420);
  };
}
window.addEventListener('arq-blocks',({detail})=>{
  for(const b of detail)if(clean(b.height)&&b.action==='gpt2-inference'&&b.success&&!heights.has(b.height)){
    heights.add(b.height);listRuns(run?.height||59260);
  }
});
window.addEventListener('hashchange',route);
archive();route();
