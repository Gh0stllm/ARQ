import {tokenizer} from './tokenizer.js';
const model='2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1';
const total=127716426, context=256;
const report=(kind,fields={})=>postMessage({kind,...fields});
let engine, codec, ids, generated, position, reader;
async function download(url, retry=false) {
  const response=await fetch(url,{cache:retry?'reload':'force-cache',credentials:'omit',signal:AbortSignal.timeout(60000)});
  if(!response.ok) throw Error('Could not load model files. Check your connection and retry.');
  return response.arrayBuffer();
}
async function load() {
  report('progress',{done:0});
  const wasm=await download('./engine.wasm',true);
  const {instance}=await WebAssembly.instantiate(wasm);
  const core=instance.exports;
  const start=core.allocate();
  const parts=[59185,...Array.from({length:25},(_,i)=>59218+i)];
  let done=0,index=0;
  async function part() {
    while(index<parts.length) {
      const i=index++, height=parts[i];
      const offset=i===0?0:55000+(i-1)*5280000;
      const length=i===0?55000:Math.min(total-offset,5280000);
      const data=await download('./'+model+'/'+height+'.bin');
      if(data.byteLength!==length) throw Error('Incomplete model. Reload to retry.');
      new Uint8Array(core.memory.buffer,start+offset,length).set(new Uint8Array(data));
      done+=length;report('progress',{done,height});
    }
  }
  await Promise.all(Array.from({length:4},part));
  report('checking');
  if(!core.verify()) throw Error('Model fingerprint mismatch. Generation blocked.');
  report('verified');engine=core;
}
async function init() {
  const bytes=await download('./tokenizer.json');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(hash!=='8414cab924d8b9b33013f0d221c5862f365ee9be39c5c2bfae8a5a9e970478a6') throw Error('Invalid tokenizer.');
  codec=tokenizer(JSON.parse(new TextDecoder().decode(bytes)));
}
// Browser-only sampling. Keep the 32 highest scores, penalize repetitions,
// then sample from the smallest set carrying at least 90% of their mass.
function choose(scores,greedy) {
  const top=[],seen=new Set(ids.slice(-48));
  for(let i=0;i<scores.length;i++) {
    const score=scores[i]/4096-(greedy?0:seen.has(i)?0.85:0);
    if(top.length===32 && score<=top[31].score) continue;
    let j=top.length;
    while(j>0 && top[j-1].score<score) j--;
    top.splice(j,0,{id:i,score});if(top.length>32)top.pop();
  }
  if(greedy) return top[0].id;
  const weights=top.map(o=>Math.exp((o.score-top[0].score)/0.75));
  const cutoff=weights.reduce((a,b)=>a+b,0)*0.90;
  let end=0,sum=0;
  while(sum<cutoff) sum+=weights[end++];
  let r=Math.random()*sum;
  for(let i=0;i<end;i++) if((r-=weights[i])<=0) return top[i].id;
  return top[0].id;
}
async function run({prompt,resume,greedy}) {
  if(!resume) {
    ids=codec.encode(prompt);
    if(!ids.length || ids.length>96) {report('invalid',{length:ids.length});return}
    if(!engine) await load();
    engine.reset();position=0;generated=0;reader=new TextDecoder();
  }
  let count=0,reason='limit',tail='';
  while(count<96 && ids.length<context) {
    const score=position===ids.length-1;
    if(!score)report('prefill',{index:position+1,total:ids.length});
    const ptr=engine.advance(ids[position++],score);
    if(!ptr)throw Error('Model context exhausted.');
    if(!score)continue;
    const id=choose(new Int32Array(engine.memory.buffer,ptr,50257),greedy);
    if(id===50256){reason='end';break}
    const text=reader.decode(codec.bytes(id),{stream:true});
    ids.push(id);generated++;count++;tail+=text;
    report('token',{text,id,generated});
    if(/[.!?。？！][”’"')\]]*\s*$/u.test(tail)){reason='sentence';break}
  }
  report('complete',{reason:ids.length>=context?'context':reason,canContinue:ids.length<context&&reason!=='end'});
}
let initialized;
self.onmessage=async ({data})=>{
  try {
    await (initialized??=init());
    if(data.kind==='decode') {
      report('decoded',{height:data.height,prompt:codec.decode(data.input),pieces:data.output.map(id=>codec.decode([id])),answer:codec.decode(data.output)});
    } else await run(data);
  } catch(error) {report('error',{message:error.message})}
};
