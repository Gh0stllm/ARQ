import {tokenizer} from './tokenizer.js';
import {field} from './field.js';
const $=id=>document.getElementById(id);
const pulse=field($('neural'),$('still'));
const codec=tokenizer(await (await fetch('/tokenizer.json')).json());
const {chunk,chain}=await (await fetch('/profile')).json();
if(chunk===100){
  $('limit').add(new Option('120',120));
  $('limit').add(new Option('200',200));
  $('limit').value='100';
}
$('block').textContent=chunk+' tokens / block';
$('block').title=chain;
let busy=false;
function update(){
  const prompt=codec.encode($('prompt').value),count=Number($('limit').value);
  const valid=$('prompt').value.trim() && prompt.length<=12;
  $('send').disabled=busy||!valid;
  const fee=(100000+80000*(prompt.length-1)+110000*count)/1e9;
  $('quote').textContent=valid?prompt.length+'/12 input tokens · '+fee.toFixed(6)+' test ARQ paid by sponsor':'Enter 1–12 tokens · No model download';
  return {prompt,count};
}
$('limit').onchange=$('prompt').oninput=update;
update();
$('composer').onsubmit=async e=>{
  e.preventDefault();
  const {prompt,count}=update();
  if($('send').disabled)return;
  busy=true;update();$('prompt').disabled=$('limit').disabled=true;
  $('records').replaceChildren();$('seed').textContent=$('prompt').value;
  for(const id of ['completion','job','total'])$(id).textContent='';
  $('phase').textContent='Awaiting first block';$('counter').textContent='0 / '+count;
  const request=crypto.randomUUID().replaceAll('-','');
  let buffer='',job='',output=[],complete=false;
  try {
    const response=await fetch('/run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt,count,request})});
    if(!response.ok)throw Error('Staging connection unavailable');
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      buffer+=value;
      const lines=buffer.split('\n');buffer=lines.pop();
      for(const line of lines){
        const d=JSON.parse(line);
        if(d.event==='declined')throw Error('Sponsor declined this request');
        if(d.event==='complete'){
          if(d.job!==job||output.length!==count)throw Error('Missing blocks');
          complete=true;break;
        }
        if(d.event!=='slot'||d.dual_votes!==4||(job&&job!==d.job)||d.offset!==output.length||
            d.ids.length!==Math.min(chunk,count-output.length))throw Error('Unexpected receipt');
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
    if(!complete)throw Error('Incomplete response');
    $('phase').textContent='Complete';
  }catch(error){$('phase').textContent=error.message}
  finally{busy=false;$('prompt').disabled=$('limit').disabled=false;update()}
};
