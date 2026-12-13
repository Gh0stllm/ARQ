import {field} from './field.js';
const $=id=>document.getElementById(id), show=(id,value)=>$(id).hidden=!value;
const text=(id,value)=>$(id).textContent=value;
const link=document.querySelector('.ai-link'), title=document.title;
const fingerprint='2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1';
let pulse,worker,busy=false,verified=false,continuable=false,seed='',result='',generated=0;
let replayTimer,run,routeKey,revision=0;
const heights=new Set([59260,61486]);
const clean=n=>Number.isSafeInteger(n)&&n>0;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function endpoint(url){return fetch(url,{cache:'no-store',signal:AbortSignal.timeout(15000)}).then(r=>{if(!r.ok)throw Error();return r.json()})}
function route(){
  const match=/^#ai(?:\/(runs)(?:\/(\d{1,14}))?)?$/.exec(location.hash);
  const active=!!match,runs=!!match?.[1];
  show('ai',active);
  document.title=active?'GPT-2 Small · ARQ Explorer':title;
  if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
  clearInterval(replayTimer);revision++;
  if(!active){if(busy)stop();routeKey=null;return}
  pulse??=field($('neural'),$('still'));
  show('studio',!runs);show('runs',runs);
  $(runs?'studio-link':'runs-link').removeAttribute('aria-current');
  $(runs?'runs-link':'studio-link').setAttribute('aria-current','page');
  if(runs){
    if(busy)stop();
    const height=match[2]?Number(match[2]):Math.max(...heights);
    if(clean(height))heights.add(height);
    listRuns(height);readRun(height);
  }else scene();
  if(routeKey!==location.hash)window.scrollTo(0,0);
  routeKey=location.hash;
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
function runner(){
  if(!worker){
    const current=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
    worker=current;
    current.onmessage=({data:d})=>{if(current===worker)receive(d)};
    current.onerror=()=>{if(current===worker)failure('Could not start the model. Try a current browser with WebAssembly enabled.')};
  }
  return worker;
}
function mode(running){
  busy=running;
  show('stop',busy);show('send',!busy);$('prompt').disabled=busy;
  show('suggestions',!seed&&!busy);show('actions',!!seed&&!busy);show('more',continuable&&!busy);
  show('invitation',!seed);show('caret',busy);
  if(!busy)show('tracker',false);
}
function stop(){
  worker?.terminate();worker=null;verified=false;continuable=false;mode(false);
  text('phase','Stopped');text('cost','Prompts stay in this browser.');scene();
}
function failure(message){
  stop();
  if(!$('runs').hidden){text('run-note','Could not decode this run. Reload to retry.');return}
  text('ai-error',message);show('ai-error',true);text('phase','Try again');
}
function receive(d){
  switch(d.kind){
    case 'decoded':if(run?.height===d.height)displayRun(d);break;
    case 'progress':
      text('phase','Loading model');show('tracker',true);
      $('tracker').querySelector('span').style.width=(d.done/127716426*100)+'%';
      $('tracker').querySelector('small').textContent=(d.done/1e6).toFixed(1)+' / 127.7 MB';
      if(d.height){$('part-'+d.height).dataset.loaded='';pulse()}
      break;
    case 'checking':text('phase','Checking SHA3-256');break;
    case 'verified':
      verified=true;show('tracker',false);text('cost','Verified model · Runs in your browser · No gas');
      text('integrity','SHA3-256 matched · 2265cc7a…1478d4e1');break;
    case 'invalid':failure('Use 1–96 prompt tokens. This prompt has '+d.length+'.');break;
    case 'prefill':
      text('phase','Reading prompt');text('counter',d.index+' / '+d.total);break;
    case 'token':
      result+=d.text;generated=d.generated;
      text('phase','Generating');text('counter',generated+' tokens');
      append('completion',d.text);$('paper').scrollTop=$('paper').scrollHeight;
      show('token-row',true);token('token-row',d.id,d.text);text('scene-value','Browser / live');
      break;
    case 'complete':
      continuable=d.canContinue;mode(false);
      text('phase',({sentence:'Sentence complete',limit:'96-token limit',context:'Context full',end:'End of text'})[d.reason]);
      text('counter',generated+' tokens');text('scene-value','Browser / complete');break;
    case 'error':failure(d.message);break;
  }
}
function generate(resume=false){
  if(busy)return;
  if(!resume){
    if(!$('prompt').value.trim()){$('prompt').focus();return}
    seed=$('prompt').value;result='';generated=0;
    text('seed',seed);text('completion','');text('token-row','');show('token-row',false);
    text('counter','Free · Private');
  }
  mode(true);show('again',true);show('ai-error',false);text('phase',verified?'Generating':'Starting');
  try{runner().postMessage({prompt:seed,resume})}catch{failure('This browser could not start a worker.')}
}
$('composer').onsubmit=e=>{e.preventDefault();generate()};
$('prompt').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();generate()}};
$('prompt').oninput=()=>{if(!busy&&seed!==$('prompt').value){show('more',false);show('again',false)}else{show('again',true);show('more',continuable)}};
$('suggestions').onclick=e=>{if(e.target.tagName==='BUTTON'){$('prompt').value=e.target.textContent;$('prompt').focus()}};
$('more').onclick=()=>generate(true);
$('again').onclick=()=>generate();
$('stop').onclick=stop;
$('clear-text').onclick=()=>{
  seed=result='';continuable=false;text('seed','');text('completion','');$('prompt').value='';
  show('token-row',false);show('ai-error',false);show('again',true);
  text('phase','Browser inference');text('counter','Free · Private');scene();mode(false);$('prompt').focus();
};
$('copy-text').onclick=async()=>{
  try{await navigator.clipboard.writeText(seed+result);text('copy-text','Copied')}catch{text('copy-text','Select text to copy')}
  setTimeout(()=>text('copy-text','Copy'),1800);
};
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
    run=b;runner().postMessage({kind:'decode',height,input:b.input,output:b.output});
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
