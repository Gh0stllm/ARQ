const {cos,sin,PI,abs,min,max,sqrt,pow,floor,round}=Math,T=PI*2
const clamp=(x,l=0,h=1)=>max(l,min(h,x))
function random(n){return ()=>{n=(Math.imul(1664525,n)+1013904223)>>>0;return n/4294967296}}
function surface(canvas){
 const box=canvas.getBoundingClientRect(),w=box.width,h=box.height
 if(!w||!h)return
 const d=min(devicePixelRatio,2,2300/w)
 canvas.width=round(w*d);canvas.height=round(h*d)
 const c=canvas.getContext('2d');c.scale(d,d)
 return {c,w,h}
}
function glow(c,x,y,r,color){
 const g=c.createRadialGradient(x,y,0,x,y,r)
 g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00')
 c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r)
}
function flare(c,x,y,k){
 glow(c,x,y,k*6,'#ff730086');glow(c,x,y,k*2,'#ffbf60ef')
 c.fillStyle='#ffeeca';c.beginPath();c.arc(x,y,k*.49,0,T);c.fill()
 c.fillStyle='#ffe4b6a0';c.fillRect(x-k*4,y-.35,k*8,.7);c.fillRect(x-.35,y-k*2,.7,k*4)
}
const palette=['#632603','#8a3306','#b94207','#dc580a','#f77710','#ff961c','#ffb041','#ffc467','#ffdc95','#fff1cb','#fffbf5']
function line(c,pts,col,width=1){
 c.lineWidth=width;c.strokeStyle=col;c.beginPath()
 for(const [x,y] of pts)c.lineTo(x,y)
 c.stroke()
}
// Render the distant dust once for each viewport. Multi-octave noise shapes the nebula.
function cosmos(w,h,x,y,r,mobile){
 const a=document.createElement('canvas');a.width=w;a.height=h
 const c=a.getContext('2d'),rand=random(951),lut=Float32Array.from({length:65536},rand)
 function noise(x,y){
  let X=floor(x),Y=floor(y)*256,u=x-floor(x),v=y-floor(y)
  u*=u*(3-2*u);v*=v*(3-2*v)
  const k=X+Y
  return (lut[k&65535]*(1-u)+lut[(k+1)&65535]*u)*(1-v)+(lut[(k+256)&65535]*(1-u)+lut[(k+257)&65535]*u)*v
 }
 const img=c.createImageData(a.width,a.height),f=img.data
 for(let j=0;j<a.height;j++)for(let i=0;i<a.width;i++){
  let u=(i-x)/r,v=(j-y)/r
  const rad=sqrt(u*u+v*v)
  const mask=mobile?clamp((1.15+v)*2.6):clamp((i/w-.23)*2.6)
  const k=4*(j*a.width+i)
  const grain=rand()*4+5
  let light=0
  if(mask>.004){
   let g=0,A=.58,U=u*2,V=v*3+u*1.6
   for(let b=0;b<5;b++){g+=noise(U,V)*A;const z=U;U=U*1.96-V*.9;V=z*.9+V*1.96;A*=.54}
   const wind=abs(v+.31*u+.2*g-.09)
   light=mask*pow(max(g,0),2.6)*(27/(.57+rad*rad)+51/(1+wind*wind*9))*(.82+rand()*.42)
  }
  f[k]=grain+light;f[k+1]=grain+light*.39;f[k+2]=grain+light*.118;f[k+3]=255
 }
 c.putImageData(img,0,0)
 for(let i=0;i<w*h/180;i++){
  const xx=rand()*w,yy=rand()*h
  c.globalAlpha=pow(rand(),3)*(mobile?clamp((yy-y+r)/r):clamp(xx/w*1.4-.4))
  const size=i%17===0?1.7:.8
  c.fillStyle=i%4?'#ffb458':'#ffe8d0';c.fillRect(xx,yy,size,size)
 }
 c.globalAlpha=1
 return a
}
// A bound book in perspective. Each leaf bends around the spine as its angle changes.
export function illustrate(canvas){
 const rand=random(105),dust=Array.from({length:330},()=>[rand(),rand(),rand(),rand()])
 let view,back,visible=true,paused=true,frame=0,prev=0,t=1.2,hover=0,dx=0
 function draw(){
  if(!view)return
  const {w,h,c}=view
  c.drawImage(back,0,0,w,h)
  const size=min(w*.416,h*.568)
  c.save();c.translate(w*.51,h*.575+sin(t)*4);c.scale(size/300,size/300)
  c.globalCompositeOperation='lighter'
  for(const [x,y,r,k] of dust){
   const u=x*790-395,v=((y*525-t*(10+16*r))%525+525)%525-280
   c.globalAlpha=(.5+.45*sin(t*1.3+10*k))*min(1,(v+280)/90,(245-v)/85)
   c.fillStyle='#ffbf61';c.fillRect(u,v,r*2,r*2)
   if(k>.98)flare(c,u,v,r*1.8)
  }
  c.globalAlpha=1
  dx+=(hover-dx)*.1
  const turn=-.19+sin(t*.52)*.08+dx*.34
  const a=cos(turn),b=sin(turn)
  function vertex(u,v,angle,layer){
   const x=259*u*cos(angle),z=173*v*(1-.12*u)
   const y=layer+u*254*sin(angle)+sin(u*PI)*(.52+sin(angle))*61+4*sin(t*1.15+u*3+v+layer*.1)*u
   const depth=z*a+x*b,zoom=850/(850-depth)
   return [(x*a-z*b)*zoom,(depth*.54-y*.84)*zoom]
  }
  function leaf(angle,h,weight,texture){
   const pos=(u,v)=>vertex(u,v,angle,h)
   c.globalAlpha=weight
   for(const v of [-1,1])line(c,Array.from({length:43},(_,i)=>pos(i/42,v)),'#ffb04b',1.15)
   line(c,[pos(1,-1),pos(1,1)],'#ffcd75',1.1)
   if(!texture)return
   for(let j=0;j<=42;j++){
    const v=j/21-1,p=[]
    for(let i=0;i<=51;i++){
     const u=i/51,xy=pos(u,v)
     if(i%3===0)p.push(xy)
     const k=sin(j*234+i*92+angle),q=.5+.5*cos(9*u+v*2-t*1.6)
     c.globalAlpha=weight*(.3+.5*q+.18*k)
     c.fillStyle=k>.6?'#fff4c2':'#ffae47'
     const r=1.22+q*.8+k*.4
     c.fillRect(xy[0],xy[1],r,r)
     if(i===51&&j%14===0)flare(c,...xy,1.3+q)
    }
    c.globalAlpha=weight*.33
    if(j%3===0)line(c,p,'#f8802e',.83)
   }
  }
  glow(c,0,0,180,'#f16c0140')
  for(let side of [-1,1]){
   for(let j=0;j<11;j++){
    const angle=.03+.017*j
    leaf(side>0?angle:PI-angle,-32+j*2,j===0?.95:.22+j*.027,false)
   }
   const theta=.25+.025*sin(t*.93)
   leaf(side>0?theta:PI-theta,0,1,true)
  }
  const cycle=((t*.153)%1)
  const angle=.25+(PI-.5)*(.5-.5*cos(cycle*PI))
  leaf(angle,0,.83,true)
  const spine=vertex(0,1,0,0),end=vertex(0,-1,0,0)
  line(c,[end,spine],'#ffe1a0',2);flare(c,...spine,4);flare(c,...end,2.4)
  for(let i=0;i<3;i++){
   const u=(t*.16+i/3)%1
   flare(c,...vertex(u,1,angle,0),1.8)
  }
  c.restore()
 }
 function run(now){
  frame=0
  if(!visible||document.hidden)return
  if(!paused)frame=requestAnimationFrame(run)
  if(now&&prev&&now-prev<32)return
  if(now&&prev)t+=min(.06,(now-prev)/1000)
  prev=now;draw()
 }
 function update(){cancelAnimationFrame(frame);run(0)}
 new ResizeObserver(()=>{
  view=surface(canvas)
  if(view){const {w,h}=view;back=cosmos(round(w),round(h),w/2,h/2,w*.43,true);update()}
 }).observe(canvas)
 new IntersectionObserver(es=>{visible=es[0].isIntersecting;update()}).observe(canvas)
 document.addEventListener('visibilitychange',update)
 canvas.onpointermove=e=>{hover=(e.clientX-canvas.getBoundingClientRect().left)/view.w-.5}
 canvas.onpointerleave=()=>hover=0
 return value=>{paused=value;update()}
}
