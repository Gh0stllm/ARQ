// The same projections are used in chat, block details and the activity feed.
export const tones={
 'opus-distill':'#ff9c72','gpt-distill':'#72ffd2','kimi-distill':'#b1a0ff',
 glm:'#93d6ff','glm-open':'#ff95b8',huihui:'#ffa575',dolphin:'#86bcff',
 gemma:'#c4adff',phi:'#a0efd0',qwen:'#ffe493'
}
const {PI,sin,cos,abs,pow}=Math,tau=2*PI
export function drawMark(c,key,w,h,t=0,pulse=0,spin=0,x=0,y=0){
 if(!Object.hasOwn(tones,key)||!w||!h)return
 const tone=tones[key],s=Math.min(h*.391,w*.31),hero=w>440&&h>180,step=hero?1:2
 const dotSize=Math.max(.92,Math.min(2.55,s/44))
 const yaw=spin+x*.6,tilt=.28+y*.5
 const ca=cos(yaw),sa=sin(yaw),cb=cos(tilt),sb=sin(tilt)
 c.save()
 c.clearRect(0,0,w,h)
 c.translate(w*.5,h*.5)
 const halo=c.createRadialGradient(0,0,0,0,0,s*1.5)
 halo.addColorStop(0,tone+'2d');halo.addColorStop(1,tone+'00')
 c.fillStyle=halo;c.fillRect(-w/2,-h/2,w,h)
 function dot(a,b,z,l=1,size=1,white=false){
  const u=a*ca-z*sa,v=z*ca+a*sa
  const depth=1+v*.15,amp=depth*s*(1+pulse*.12)
  const k=dotSize*depth*size*(1+pulse*.35)
  c.fillStyle=white?'#fffaff':tone
  c.globalAlpha=Math.max(.02,Math.min(1,l*(.73+v*.34)+pulse*.14))
  c.fillRect(u*amp-k/2,(b*cb-v*sb)*amp-k/2,k,k)
 }
 for(let i=0;i<(hero?174:38);i++){
  const a=i*2.39996+t*.045,r=1.1+(i*29%97)*.022
  dot(r*cos(a),.48*r*sin(a),0,.16+.12*cos(i+t),i%7?.57:1)
 }
 if(key==='opus-distill'){
  // Curved petal ribs open in alternating layers.
  for(let j=0;j<16;j++)for(let i=1;i<=36;i+=step){
   const r=i/36,p=j*tau/16+t*.16,flex=sin(t*1.35+j*PI)*.115
   for(let k=-3;k<=3;k+=step){
    const a=p+.47*r+.158*(k/3)*sin(PI*r)
    const d=r*(.92+flex+.11*(j%2))-.055*k*k*r/9
    const z=.42*sin(r*3.9+t*.88+j*PI)+.07*k
    dot(d*cos(a),d*sin(a),z,.48+.41*abs(k)/3,.73+.28*r,k===-3&&i%3===0)
   }
  }
 }else if(key==='gpt-distill'){
  // Nested lattices turn around different axes. A wave traces each edge.
  for(let j=0;j<3;j++){
   const a=t*(.48-.14*j)+j*.53+.28,b=t*.19+.34*j,rad=.62-j*.15
   for(let f=0;f<3;f++)for(let e=0;e<4;e++)for(let i=0;i<=30;i+=step){
    const m=i/15-1,u=e&1?1:-1,v=e&2?1:-1
    const X=f===0?m:u,Y=f===1?m:f===0?u:v,z=f===2?m:v
    const xx=X*cos(a)-z*sin(a),zz=X*sin(a)+z*cos(a)
    const wave=pow(.5+.5*cos(i*.21-t*3.1+j*1.1),7)
    dot(rad*xx,rad*(Y*cos(b)-zz*sin(b)),rad*(zz*cos(b)+Y*sin(b)),.74+.38*wave,1+wave*.8,wave>.85)
   }
  }
 }else if(key==='kimi-distill'){
  // A lit spherical crescent crosses an orbit tilted toward the viewer.
  for(let j=1;j<46;j+=step){
   const v=PI*j/46
   for(let i=0;i<75;i+=step){
    const u=tau*i/75+t*.17,a=cos(u)*sin(v),b=cos(v),z=sin(u)*sin(v)
    const lit=-a*.82+z*(.18+.44*sin(t*.61))
    if(z>-.08)dot(.81*a,.81*b,.81*z,lit>0?.42+.65*lit:.135,.95+lit*.4,lit>.78)
   }
  }
  for(let j=0;j<3;j++)for(let i=0;i<144;i+=step){
   const a=tau*i/144+t*(.57+j*.15),r=1.21+j*.092
   if(sin(a)<0&&abs(cos(a)*r)<.74)continue
   dot(r*cos(a),-.42*cos(a)+.14*sin(a),.5*sin(a),.68-j*.16,i<3?2.4:1,i<3)
  }
 }else{
  const n=['glm','glm-open','huihui','dolphin','gemma','phi','qwen'].indexOf(key)
  for(let i=0;i<160;i+=step)for(let j=0;j<16;j+=step){
   const u=i/160*tau,b=j/16*tau,r=1+.21*cos(b+t),v=t+.38*b
   if(n===0)dot(1.36*cos(u)*r,.65*sin(2*u+sin(t)*.27)*r,sin(u)*.54+.18*sin(b),.8)
   if(n===1)dot(r*cos(u),r*sin(u),.62*sin(3*u+t)+.15*sin(b),.78)
   if(n===2)dot(r*cos(u)*(.62+.38*cos(5*u+v)),r*sin(u)*(.62+.38*cos(5*u+v)),.45*sin(b+t),.75)
   if(n===3)dot(1.58*(u/PI-1),.64*sin(2*u+v)*sin(u*.5),.5*cos(b+t+u),.66)
   if(n===4)dot(.8*cos(u)*(1-abs(j-8)/8),j/8-1,.8*sin(u)*(1-abs(j-8)/8),.62)
   if(n===5)dot((u/PI-1)*1.45,.65*sin(2*u+t)+.23*cos(b),.52*cos(2*u+t)+.22*sin(b),.7)
   if(n===6)dot(1.1*cos(u+v)*cos(b),.86*sin(u+v)*cos(b),.8*sin(b),.63)
  }
 }
 c.restore()
}
export function badge(model,size=68){
 const canvas=document.createElement('canvas')
 canvas.width=2*size;canvas.height=2*size
 canvas.style.width=canvas.style.height=size+'px'
 canvas.setAttribute('aria-hidden','true')
 const c=canvas.getContext('2d'),start=performance.now()
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 let prev=-100
 function frame(now){
  if(now-prev>=50){
   const age=(now-start)/1000
   drawMark(c,model,canvas.width,canvas.height,age,reduced.matches?0:Math.max(0,1-age/2))
   prev=now
  }
  if(!reduced.matches&&now-start<4800)requestAnimationFrame(next)
 }
 function next(now){if(canvas.isConnected)frame(now)}
 frame(start)
 return canvas
}
