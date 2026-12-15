import {models,medianSeconds,uncensored} from './directory.js'
import {drawMark} from './signatures.js'
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
const visible=new Map()
const observer=new IntersectionObserver(rows=>{
 for(const r of rows)visible.set(r.target,r.isIntersecting)
})
const views=[]
function add(root,tag,text,cls){
 const e=document.createElement(tag)
 if(cls)e.className=cls
 if(text)e.textContent=text
 root.append(e)
 return e
}
for(const [key,[name,tone,path]] of Object.entries(models)){
 const card=add(document.querySelector('#chats'),'article')
 card.style.setProperty('--tone',tone)
 const link=add(card,'a')
 link.href='https://'+path
 const time=add(link,'div',medianSeconds[key].toFixed(1)+'s','time')
 add(time,'span','↗')
 const c=add(link,'canvas')
 c.width=360;c.height=205;c.setAttribute('aria-hidden','true')
 const ctx=c.getContext('2d')
 if(ctx){
  const render=(t,v)=>drawMark(ctx,key,c.width,c.height,t,v*.65,t*.12+v*.5)
  render(0,0)
  observer.observe(card)
  views.push({card,render})
 }
 add(link,'h3',name)
 if(uncensored.has(key))add(link,'small','(Uncensored)')
 if(['phi','qwen','gemma'].includes(key))add(card,'a','Private chat ↗','private').href='/'+key+'/private.html'
}
let frame,prev=0
function animate(t){
 if(document.hidden||reduce.matches)return
 if(t-prev>62){
  for(const {card,render} of views)if(visible.get(card))render(t/1200,Number(card.matches(':hover,:focus-within')))
  prev=t
 }
 frame=requestAnimationFrame(animate)
}
function restart(){cancelAnimationFrame(frame);animate(performance.now())}
document.addEventListener('visibilitychange',restart)
reduce.onchange=restart
restart()
