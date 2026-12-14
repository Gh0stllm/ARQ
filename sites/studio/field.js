import {drawMark} from './signatures.js'
export function sculpture(canvas,gemma){
 const c=canvas.getContext('2d'),btn=document.getElementById('motion'),box=canvas.parentElement
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 const {sin,cos,PI}=Math,T=PI*2
 let rest=reduced.matches,frame=0,prev=0,time=0,spin=0,aim=0,px=0,py=0,show=true,burst=0
 function draw(){
  const w=canvas.clientWidth,h=canvas.clientHeight,d=Math.min(2,devicePixelRatio)
  if(!w||!h)return
  if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=w*d;canvas.height=h*d}
  const key=document.documentElement.dataset.model
  if(key!=='gemma'&&key!=='phi'){
   c.setTransform(d,0,0,d,0,0)
   drawMark(c,key,w,h,time,burst,spin,px,py)
   return
  }
  c.setTransform(d,0,0,d,d*w/2,d*h*.49)
  c.clearRect(-w,-h,2*w,2*h)
  const scale=Math.min(h*.395,w*.26),t=time,angle=.42+spin+px*.36+t*.24,xTilt=py*.29+.1*sin(t)
  const colors=gemma?['#d5bcff','#a684ff','#fff7ff','#805ff4']:['#8bffe0','#4bcba7','#edfffc','#61b9dd']
  const halo=c.createRadialGradient(0,0,0,0,0,1.65*scale)
  halo.addColorStop(0,gemma?'#ab83ff24':'#64f3bf1e');halo.addColorStop(1,'transparent')
  c.fillStyle=halo;c.fillRect(-w/2,-h/2,w,h)
  function dot(x,y,r,a,col){
   c.globalAlpha=Math.max(.015,Math.min(1,a));c.fillStyle=colors[col];c.fillRect(x*scale-r/2,y*scale-r/2,r,r)
  }
  for(let j=0;j<240;j++){
   const a=j*2.391+t*.035,r=1.14+(j*37%193)/69
   dot(r*cos(a),r*.4*sin(a),j%9?1:2,.14+.12*sin(t+j),j%2)
  }
  const yaw=cos(angle),turn=sin(angle)
  function vertex(x,y,z,k){
   const u=x*yaw-z*turn,v=x*turn+z*yaw
   const depth=1+.14*v,a=.62+.37*v
   const out=burst*.27*(.5+.5*cos(k*29))
   dot(u*depth*(1+out),(y*cos(xTilt)-v*sin(xTilt))*depth*(1+out),(.92+a*1.55)*(1+burst*.35),a*(.77+.23*sin(t*3+5*y+k*.02)),k%21===0?2:v<-.22?3:k%2)
  }
  if(gemma){
   for(let j=0;j<8;j++){
    const a=T*j/8,b=a+T/8
    for(let i=0;i<=40;i++)for(let f=0;f<=i;f++){
     const r=i/40,u=f/40,v=r-u
     if(i%2&&f&&f!==i)continue
     const x=.91*(u*cos(a)+v*cos(b)),z=.91*(u*sin(a)+v*sin(b))
     const y=-1.08+1.02*r+.06*sin(t*2)
     vertex(x,y,z,j*40+i+f);vertex(x,-y-.07,z,i*20+j+f)
    }
   }
   for(let j=0;j<300;j++){
    const a=T*j/300+t*.32
    dot(1.47*cos(a),.26*sin(a)+.29*cos(a),j%6?1.2:2.2,.5+.4*cos(a*3+t),j%7?0:2)
   }
  }else{
   for(let i=0;i<180;i++)for(let j=0;j<24;j++){
    const u=i/179*T,a=u*2.2+t*1.45+spin*2+px,b=T*j/24,r=.33+.08*cos(u*3+t)
    const x=(u/PI-1)*1.72,y=.58*sin(a)+r*sin(a+b),z=.6*cos(a)+r*cos(a+b)
    const s=.5+.5*sin(b*2+u+t)
    dot(x*(1+burst*.14)+.1*z,(y+z*xTilt)*(.45+.55*sin(u*.5)),1.2+1.6*s,.45+.36*z+.16*s,j%11===0?2:j%3?0:3)
   }
  }
  c.globalAlpha=1
 }
 function tick(now){
  if(!show||document.hidden||rest)return
  if(now-prev>=32){
   time+=Math.min(65,now-prev)*.001;prev=now
   burst*=.925;spin+=(aim-spin)*.085;draw()
  }
  frame=requestAnimationFrame(tick)
 }
 function sync(){
  cancelAnimationFrame(frame);btn.textContent=rest?'▶':'Ⅱ'
  document.documentElement.classList.toggle('motion-paused',rest)
  btn.setAttribute('aria-label',rest?'Play animation':'Pause animation')
  draw();tick(performance.now())
 }
 box.onpointermove=e=>{const r=box.getBoundingClientRect();px=(e.clientX-r.left)/r.width-.5;py=(e.clientY-r.top)/r.height-.5}
 box.onpointerleave=()=>{px=py=0}
 box.onclick=()=>{aim+=PI*.85;if(rest){spin=aim;draw()}else burst=1}
 btn.onclick=()=>{rest=!rest;sync()}
 reduced.onchange=()=>{rest=reduced.matches;sync()}
 new ResizeObserver(draw).observe(box)
 new IntersectionObserver(([e])=>{show=e.isIntersecting;sync()}).observe(box)
 document.addEventListener('visibilitychange',sync);sync()
}
