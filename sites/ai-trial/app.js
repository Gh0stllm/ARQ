import {tokenizer} from './tokenizer.js';
import {field} from './field.js';
const $=id=>document.getElementById(id);
const pulse=field($('neural'),$('still'));
const storage='arq-stage-pending';
let busy=false,codec,chunk,chain,online=false;
const remember=req=>{try{if(req)sessionStorage.setItem(storage,JSON.stringify(req));else sessionStorage.removeItem(storage)}catch{}};
function update(){
  const prompt=codec?.encode($('prompt').value)||[],count=Number($('limit').value);
  const valid=codec&&prompt.length&&$('prompt').value.trim() && prompt.length<=12;
  $('send').disabled=busy||!valid||!online;
  const fee=(100000+80000*(prompt.length-1)+110000*count)/1e9;
  $('quote').textContent=valid?prompt.length+'/12 input tokens · '+fee.toFixed(6)+' test ARQ paid by sponsor':'Enter 1–12 tokens · No model download';
  return {prompt,count};
}
async function status(){
  const p=await (await fetch('/profile',{cache:'no-store',signal:AbortSignal.timeout(6000)})).json();
  online=p.online!==false && (p.remaining===undefined||p.remaining>45);
  $('network').textContent=!online?'Preview ended':p.capacity?
    'Category 5 · '+p.occupied+' / '+p.capacity+' queue slots in use':
    'Category 5 · '+Math.ceil(p.remaining/60)+' min left';
  return p;
}
async function run(req,resume){
  const {prompt,count,request}=req;
  busy=true;update();$('prompt').disabled=$('limit').disabled=true;
  $('records').replaceChildren();$('seed').textContent=codec.decode(prompt);
  for(const id of ['completion','job','total'])$(id).textContent='';
  $('phase').textContent=resume?'Restoring request':'Awaiting first block';
  $('counter').textContent='0 / '+count;
  let job='',output=[],complete=false;
  try {
    for(let attempt=0;attempt<3&&!complete;attempt++){
      const restoring=resume||attempt>0;
      let response;
      try{
        response=await fetch(restoring?'/resume':'/run',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(restoring?{request}:{prompt,count,request}),signal:AbortSignal.timeout(145000)});
      }catch{continue}
      if(!response.ok){
        const errors={400:'Check prompt length',403:'Reopen the original link',404:'Request unavailable. Check the last result.',409:'A prompt is already running',429:'Queue full. Try again in a minute.',503:'Staging is paused'};
        throw Error(errors[response.status]||'Connection lost. Check again shortly.');
      }
      const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer='';
      for(;;){
        let result;
        try{result=await reader.read()}catch{break}
        if(result.done)break;
        buffer+=result.value;
        const lines=buffer.split('\n');buffer=lines.pop();
        for(const line of lines){
          const d=JSON.parse(line);
          if(d.event==='queue'){
            $('phase').textContent=d.ahead?d.ahead+' ahead in queue':'Awaiting confirmed block';
            continue;
          }
          if(d.event==='lost')throw Error(d.submitted?'Connection lost. Result unknown.':'Disconnected before submission');
          if(d.event==='declined')throw Error('Sponsor declined this request');
          if(d.event==='complete'){
            if(d.job!==job||output.length!==count)throw Error('Missing blocks');
            complete=true;break;
          }
          if(d.event!=='slot'||d.dual_votes!==4||(job&&job!==d.job)||
              d.ids.length!==Math.min(chunk,count-d.offset))throw Error('Unexpected receipt');
          if(d.offset<output.length&&d.ids.every((v,i)=>output[d.offset+i]===v))continue;
          if(d.offset!==output.length)throw Error('Unexpected token offset');
          job=d.job;output.push(...d.ids);pulse();
          $('job').textContent='Request '+job;
          $('phase').textContent='Confirmed on staging';$('block').textContent='#'+d.height;
          $('votes').textContent='4 / 4 dual votes';
          $('counter').textContent=output.length+' / '+count;
          $('completion').textContent=codec.decode(output);$('paper').scrollTop=$('paper').scrollHeight;
          const row=$('records').insertRow();
          for(const item of ['#'+d.height,d.ids.length,d.elapsed_s.toFixed(2)+' s',d.root]) {
            const cell=row.insertCell();cell.textContent=item;cell.title=item;
          }
        }
      }
    }
    if(!complete)throw Error('Disconnected. Reload to check this request.');
    $('phase').textContent='Complete';remember(null);
  }catch(error){
    $('phase').textContent=error.message;
    if(!error.message.includes('Reload'))remember(null);
  }finally{
    busy=false;$('prompt').disabled=$('limit').disabled=false;
    await status().catch(()=>{online=false});update();
  }
}
$('limit').onchange=$('prompt').oninput=update;
$('composer').onsubmit=async e=>{
  e.preventDefault();
  const {prompt,count}=update();
  if($('send').disabled)return;
  const req={chain,prompt,count,request:crypto.randomUUID().replaceAll('-','')};
  remember(req);
  await run(req,false);
};
async function init(){
  const [p,dict]=await Promise.all([status(),fetch('/tokenizer.json').then(r=>r.json())]);
  codec=tokenizer(dict);chunk=p.chunk;chain=p.chain;
  if(chunk===100){
    $('limit').add(new Option('120',120));
    $('limit').add(new Option('200',200));
    $('limit').value='60';
  }
  $('block').textContent=chunk+' tokens / block';$('block').title=chain;
  update();
  setInterval(async()=>{
    if(document.hidden)return;
    try{await status()}catch{online=false;$('network').textContent='Reconnecting…'}
    update();
  },15000);
  let req;
  try{req=JSON.parse(sessionStorage.getItem(storage))}catch{}
  if(req?.chain===chain && typeof req.request==='string' && Array.isArray(req.prompt)){
    $('prompt').value=codec.decode(req.prompt);$('limit').value=String(req.count);
    await run(req,true);
  }else remember(null);
}
init().catch(()=>{$('phase').textContent='Could not load the studio';$('quote').textContent='Reload to reconnect.'});
