const gate=document.querySelector('#launch'),end=Date.parse(gate.dataset.end)
const clock=document.querySelector('#timeleft'),canvas=gate.querySelector('canvas')
const pen=canvas.getContext('2d'),reduce=matchMedia('(prefers-reduced-motion: reduce)')
const tau=Math.PI*2
let W,H,U,frame,timer,last=0,stamp='',then=performance.now(),time=Date.now(),revealed=false,dx=0,dy=0
const now=()=>time+performance.now()-then
async function sync(){
 try{
  const r=await fetch('/launch.js',{method:'HEAD',cache:'no-store',signal:AbortSignal.timeout(2600)})
  const server=Date.parse(r.headers.get('date'))
  if(r.ok&&Number.isFinite(server)){time=server;then=performance.now()}
 }catch{time=Date.now();then=performance.now()}
}
function fit(){
 if(!pen)return
 const d=Math.min(window.devicePixelRatio||1,2)
 W=gate.clientWidth;H=gate.clientHeight
 U=Math.min(W*(W<=550?.91:.86),1.4*H,1220)
 canvas.width=Math.round(W*d);canvas.height=Math.round(H*d)
 pen.setTransform(d,0,0,d,W*d/2,H*d/2)
}
const glyphs=[
 [62,99,99,103,107,115,99,99,62],[12,28,60,12,12,12,12,12,63],
 [62,99,3,3,14,56,96,96,127],[126,3,3,6,30,3,3,99,62],
 [6,14,30,54,102,102,127,6,6],[127,96,96,126,3,3,3,99,62],
 [30,48,96,126,99,99,99,99,62],[127,3,6,6,12,12,24,24,24],
 [62,99,99,99,62,99,99,99,62],[62,99,99,99,63,3,3,6,60]
]
function dot(x,y,r){
 pen.moveTo(x+r,y);pen.arc(x,y,r,0,tau)
}
function lattice(t){
 const w=W*.56,h=H*.5
 // Two folded meshes. Each row has a different depth and phase.
 for(const side of [-1,1]){
  const m=side===1?1.7:0,cols=Math.min(158,Math.ceil(W/7)),rows=30
  let prev=[]
  for(let j=0;j<=rows;j++){
   const v=j/rows,pts=[]
   pen.beginPath()
   for(let i=0;i<=cols;i++){
    const u=i/cols,a=6.1*u+t*.25+m+v*1.6
    const z=Math.sin(a+v*2),fold=Math.cos(a*.79-t*.07)
    const x=w*(u*2-1)+side*(v-.5)*36+dx*z*12
    const y=side*h*(.78+.16*Math.sin(a)+.36*(v-.5)*fold)+dy*z*11
    pts.push([x,y,z])
    if(i)pen.lineTo(x,y);else pen.moveTo(x,y)
    if(prev.length&&i%3===0){pen.lineTo(...prev[i].slice(0,2));pen.moveTo(x,y)}
   }
   pen.strokeStyle='rgba(245,146,54,'+(.034+.068*Math.sin(Math.PI*v))+')';pen.stroke()
   for(let k=0;k<3;k++){
    pen.beginPath()
    for(let i=0;i<=cols;i++){
     const [x,y,z]=pts[i],pulse=(i/cols-t*.085+v*.15+m+500)%1
     if((pulse<.024?2:z>.23?1:0)===k)dot(x,y,(k===2?1.35:.62+.32*z)*(W<600?.79:1))
    }
    pen.fillStyle=['#9a5e2c','#dd9049','#ffdfad'][k];pen.fill()
   }
   prev=pts
  }
 }
}
function draw(ms){
 const t=reduce.matches?0:ms*.001
 pen.clearRect(-W/2,-H/2,W,H)
 pen.lineWidth=.65
 lattice(t)
 const step=U/60
 // The second hand moves across a 60-point scale beneath the display.
 const y=Math.max(U*.161,H*.16),p=(60-Number(stamp.slice(-2)))%60
 for(let i=0;i<60;i++){
  const x=(i-29.5)*U*.009,b=i===p?7:i%5===0?4:2
  pen.fillStyle=i===p?'#fff1cc':i<p?'#e99040':'#604123'
  pen.fillRect(x-.7,y-b,1.4,b*2)
 }
 const phase=reduce.matches?1:Math.min(1,((now()-end)%1000+1000)%1000/340)
 for(let i=0;i<6;i++){
  const x=(Math.floor(i/2)-1)*U*.375+(i%2?4:-4)*step
  const glyph=glyphs[+stamp[i]],before=glyphs[+prior[i]]||glyph
  for(let y=0;y<9;y++){
   const f=Math.max(0,Math.min(1,phase*2-y/8))
   for(let c=0;c<7;c++){
    const bit=1<<(6-c),on=!!(glyph[y]&bit),old=!!(before[y]&bit)
    const s=old===on?+on:on?f:1-f
    const a=x+(c-3)*step,b=(y-4)*step
    pen.beginPath();dot(a,b,(.115+.306*s)*step)
    pen.fillStyle=s===0?'#52351f':old!==on&&phase<1?'#fff3d5':i<4?'#ffe6c4':'#ffa545'
    pen.fill()
   }
  }
 }
 pen.beginPath()
 for(const x of [-.1875,.1875])for(const y of [-1.6,1.6])dot(U*x,step*y,step*(.5+.14*Math.cos(t*tau)))
 pen.fillStyle='#ffab4d';pen.fill()
 gate.classList.add('drawn')
}
let prior=''
function tick(){
 clearTimeout(timer)
 const rem=Math.max(0,Math.ceil((end-now())/1000))
 if(!rem||!Number.isFinite(rem)){reveal();return}
 const parts=[Math.floor(rem/3600),Math.floor(rem/60)%60,rem%60].map(n=>String(n).padStart(2,'0'))
 prior=stamp||parts.join('');stamp=parts.join('')
 clock.textContent=parts.join(':')
 clock.setAttribute('aria-label',parts[0]+' hours '+parts[1]+' minutes '+parts[2]+' seconds')
 timer=setTimeout(tick,Math.max(12,end-now()-(rem-1)*1000+3))
 if(pen&&!document.hidden)draw(performance.now())
}
function animate(t){
 if(revealed||reduce.matches||document.hidden||!pen)return
 if(t-last>33){last=t;draw(t)}
 frame=requestAnimationFrame(animate)
}
function start(){
 cancelAnimationFrame(frame)
 if(revealed)return
 fit();tick();animate(performance.now())
}
function point(e){dx=e.clientX/W-.5;dy=e.clientY/H-.5}
function reveal(){
 if(revealed)return
 revealed=true
 clearTimeout(timer);clearInterval(resync);cancelAnimationFrame(frame)
 window.removeEventListener('resize',start)
 document.removeEventListener('visibilitychange',resume)
 reduce.removeEventListener('change',start)
 const page=document.querySelector('#home-content')
 page.replaceWith(page.content);gate.remove()
 if(!reduce.matches)document.body.animate([{opacity:0,filter:'blur(6px)'},{opacity:1,filter:'none'}],{duration:680})
 import('./site.js')
}
async function resume(){if(!document.hidden&&!revealed){await sync();start()}}
const resync=setInterval(resume,300000)
window.addEventListener('pageshow',e=>{if(e.persisted)resume()})
window.addEventListener('resize',start)
reduce.addEventListener('change',start)
document.addEventListener('visibilitychange',resume)
gate.addEventListener('pointermove',point)
await sync()
start()
