// Orthographic lattice with an independently rotating, twelve-position orbital dial.
import {color} from './kinds.mjs'
const {cos,sin,abs,PI,floor}=Math,T=2*PI
function hash(n){const x=sin(n*42.331+12)*47261.04;return x-floor(x)}
const dust=Array.from({length:480},(_,j)=>[hash(j)*2-1,hash(567+j)*2-1,hash(877+j)])
const points=[]
for(let y=-10;y<=10;y++)for(let x=-10;x<=10;x++)for(let z=-10;z<=10;z++){
 const edge=Number(abs(x)===10)+Number(abs(y)===10)+Number(abs(z)===10)
 if(edge||(!(y%4)&&!(x%4)&&!(z%4)))points.push([x/10,y/10,z/10,edge,hash(points.length)])
}
const clamp=x=>Math.max(0,Math.min(1,x))
export function constellation(canvas){
 const c=canvas.getContext('2d')
 let ax=0,ay=0,dx=0,dy=0
 canvas.addEventListener('pointermove',e=>{
  const r=canvas.getBoundingClientRect()
  dx=(e.clientX-r.left)/r.width-.5;dy=(e.clientY-r.top)/r.height-.5
 })
 canvas.addEventListener('pointerleave',()=>{dx=0;dy=0})
 return function draw(kind,t,progress,burst,tx,signers){
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)return
  const dpr=Math.min(devicePixelRatio,2),u=Math.min(w*.197,h*.213)
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
   canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
  }
  c.setTransform(dpr,0,0,dpr,w*dpr*.5,h*dpr*.51)
  c.clearRect(-w,-h,w*2,h*2)
  ax+=(dx-ax)*.065;ay+=(dy-ay)*.065
  const tone=color(kind),isAI=kind==='model-events'||kind.endsWith('-weights')||kind.startsWith('qwen')||kind.startsWith('gpt')
  const dot=(x,y,r,alpha,ink=tone)=>{
   c.fillStyle=ink;c.globalAlpha=clamp(alpha);c.fillRect(x-r*.5,y-r*.5,r,r)
  }
  function glow(x,y,r,a,ink=tone){
   const gr=c.createRadialGradient(x,y,0,x,y,r)
   gr.addColorStop(0,ink);gr.addColorStop(1,ink+'00')
   c.globalAlpha=clamp(a);c.fillStyle=gr;c.fillRect(x-r,y-r,2*r,2*r)
  }
  const line=(p,q,a=.4,ink=tone)=>{
   c.globalAlpha=a;c.strokeStyle=ink;c.beginPath();c.moveTo(...p);c.lineTo(...q);c.stroke()
  }
  c.lineWidth=.85
  glow(0,-10,u*2.45,.14)
  for(const [x,y,n] of dust)dot((x*w*.61+ax*11*n),y*h*.5+sin(n*T+t*.46)*9,n*1.5+.3,.2+n*.28+.2*sin(t+n*26))
  // Concentric etching, with an interval arc and a traveling sweep.
  const orbit=(a,r)=>[cos(a)*r*u,sin(a)*r*u*.42+u*.25]
  for(let j=0;j<4;j++){
   const r=1.81+j*.2+burst*.12
   c.strokeStyle=tone;c.globalAlpha=.12+.055*(j%2);c.beginPath()
   c.ellipse(0,u*.25,u*r,u*r*.42,0,0,T);c.stroke()
  }
  for(let j=0;j<192;j++){
   const a=T*j/192+PI
   line(orbit(a,2.24),orbit(a,j%16?2.28:2.36),j<progress*192?.8:.13)
  }
  for(let i=0;i<Math.min(4,Math.max(1,tx));i++){
   for(let k=0;k<57;k++){
    const a=t*.87-k*.011+i*2.1
    dot(...orbit(a,1.81+.2*i),k?1.7:4,1-k/57,k?tone:'#fff7db')
   }
  }
  if(burst){
   c.globalAlpha=burst*.75;c.strokeStyle=tone;c.beginPath();c.arc(0,0,(1-burst)*u*2.9,0,T);c.stroke()
  }
  const yaw=.78+.25*sin(t*.5)+ax*.94,pitch=.52+.08*cos(t*.67)+ay*.52
  const ca=cos(yaw),sa=sin(yaw),cp=cos(pitch),sp=sin(pitch)
  const project=(x,y,z)=>[(x*ca-z*sa)*u,((x*sa+z*ca)*sp+y*cp)*u-9+sin(t*1.3)*3]
  const expansion=.07+.13*burst+.065*sin(t*2)
  const core=.43+.055*sin(t*1.7)+burst*.24
  for(let i=0;i<12;i++){
   const a=i*T/12+t*.085,pos=orbit(a,2.05)
   const lit=signers.includes(i)
   const dest=project(cos(a)*core,0,sin(a)*core)
   if(lit){
    line(pos,dest,.23)
    const f=(t*.75+i*.17)%1
    dot(pos[0]*(1-f)+dest[0]*f,pos[1]*(1-f)+dest[1]*f,2.6,.94)
    glow(...pos,13,.53)
   }
   dot(...pos,lit?5:3,lit?1:.4,lit?'#fff1cd':tone)
  }
  c.globalCompositeOperation='lighter'
  for(let j=0;j<3;j++){
   const y=(j-1)*(.34+.1*sin(t*2))
   const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>project(a*core,y,b*core))
   for(let k=0;k<4;k++)line(corners[k],corners[(k+1)%4],.6)
  }
  for(let n=0;n<4;n++){
   const a=n*T/4+t*.28
   for(let k=0;k<95;k++){
    const p=k/95*T+a,r=.21+.25*sin(k/95*PI)
    dot(...project(r*cos(p),.14*sin(3*p+t*2),r*sin(p)),1.65,.4)
   }
  }
  glow(0,-8,u*.6,.48)
  // Active layer condenses from a cloud. Ghost points retain the full silhouette.
  const cut=1-2*progress
  for(const [x,y,z,edge,n] of points){
   const near=x*sa+z*ca,front=(z===1||x===1||y===-1)
   const diff=y-cut+n*.24,formed=clamp(diff*5)
   const layer=1-clamp(abs(diff)*8)
   const offset=(1-formed)*(.03+n*.2)+expansion*(y<-.4||y>.4?1:0)
   const [px,py]=project(x*(1+offset*.35),y+Math.sign(y)*offset,z*(1+offset*.35))
   const flicker=.86+.14*sin(t*3+n*30)
   const glowEdge=edge>1||(edge&&abs(y)===.4)
   const size=(glowEdge?2.2:1.45)+layer*1.25+n*.48
   const weight=glowEdge?.87:front?.56:.18
   const opacity=weight*(.2+formed*.8)*flicker+.28*layer+.035*near
   dot(px,py,size,opacity,layer>.6||edge>1&&n>.66?'#ffeed3':tone)
   if(n>.963&&layer>.45)glow(px,py,13,layer*.65)
  }
  for(const j of [-1,1])for(const k of [-1,1]){
   const x=j*u*1.89,y=k*u*1.72
   line([x,y],[x-10*j,y],.65);line([x,y],[x,y-10*k],.65)
  }
  if(isAI)for(let strand=0;strand<2;strand++)for(let j=-80;j<80;j++){
   const a=j/14+t*2+strand*PI
   dot(...project(cos(a)*.82,j/56,sin(a)*.82),2.9,.85,'#f7ffff')
  }
  c.globalAlpha=1;c.globalCompositeOperation='source-over'
 }
}
