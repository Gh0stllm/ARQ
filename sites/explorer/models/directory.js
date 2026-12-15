import {drawMark} from './signatures.js'

// Shared with the activity page. Benchmark order, not current queue latency.
export const models={
 phi:['Phi-4 Mini','#a0efd0','phi.arq.fyi/',2377,'88c00229914083cd112853aab84ed51b87bdf6b9ce42f532d8c85c7c63b1730a'],
 gemma:['Gemma 3 4B','#c4adff','gemma.arq.fyi/',2375,'04a43a22e8d2003deda5acc262f68ec1005fa76c735a9962a8c77042a74a7d19'],
 'glm-open':['Huihui GLM-4.7','#ff95b8','phi.arq.fyi/glm-open/'],
 glm:['GLM-4.7 Flash','#a6d3ff','gemma.arq.fyi/glm/'],
 huihui:['Huihui Qwen3','#ffa575','gemma.arq.fyi/huihui/'],
 dolphin:['Dolphin 7B','#8abfff','phi.arq.fyi/dolphin/'],
 qwen:['Qwen3 1.7B','#ffe493','qwen.arq.fyi/'],
 'gpt-distill':['GPT-5.2 Distill','#7de6bd','gpt.arq.fyi/'],
 'kimi-distill':['Kimi 2.5 Distill','#b8adff','kimi.arq.fyi/'],
 'opus-distill':['Opus 4.6 Distill','#ffa386','opus.arq.fyi/']
}
export const medianSeconds={"phi": 1.3, "gemma": 1.4, "glm-open": 1.8, "glm": 1.9, "huihui": 1.9, "dolphin": 2.7, "qwen": 8.4, "gpt-distill": 11.3, "kimi-distill": 13.5, "opus-distill": 17.0}

function modelLink(key,[name,tone,path]){
 const a=document.createElement('a'),icon=document.createElement('canvas'),label=document.createElement('span')
 a.href='https://'+path
 a.dataset.chat=key
 a.style.setProperty('--ink',tone)
 label.textContent=name
 icon.width=icon.height=80
 icon.setAttribute('aria-hidden','true')
 a.append(icon,label)
 const ctx=icon.getContext('2d')
 if(!ctx){icon.hidden=true;return a}
 const draw=t=>drawMark(ctx,key,80,80,t,.15,t*.45)
 draw(0)
 let frame
 function animate(){
  if(frame||matchMedia('(prefers-reduced-motion: reduce)').matches)return
  const start=performance.now()
  function tick(now){
   const t=(now-start)/1000
   if(t>=1.4||!a.isConnected){frame=null;draw(0);return}
   draw(2.5*Math.sin(t*Math.PI/1.4))
   frame=requestAnimationFrame(tick)
  }
  frame=requestAnimationFrame(tick)
 }
 a.addEventListener('pointerenter',animate)
 a.addEventListener('focus',animate)
 return a
}
for(const list of document.querySelectorAll('[data-chat-list]')){
 for(const [key,model] of Object.entries(models))list.append(modelLink(key,model))
}
