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
function points(img){
 const a=document.createElement('canvas')
 const w=a.width=img.naturalWidth,h=a.height=img.naturalHeight,c=a.getContext('2d',{willReadFrequently:true})
 c.drawImage(img,0,0)
 const map=c.getImageData(0,0,w,h).data,rand=random(72),pts=[]
 for(let i=0;i<7200;i++){
  let x,y,k
  do{x=rand();y=rand();k=4*(floor(y*h)*w+floor(x*w))}
  while(map[k+3]<135)
  const z=rand()-.5,q=rand(),l=rand()
  const px=(x-.5)*.99,py=(y-.52)*1.07
  const a=i%20-9.5,b=(floor(i/20)%20)-9.5,d=floor(i/400)-8.5
  const t=i/7200*T*2.25+(i%2)*PI,dist=.295+.042*z
  const strand=[dist*cos(t),(i/7200-.5)*1.01,dist*sin(t)]
  if(i%4===0){strand[0]*=2*q-1;strand[2]*=2*q-1;strand[1]=round(strand[1]*25)/25}
  const shapes=[[px,py,z*.073],[a/28,b/28,d/28],strand]
  pts.push({shapes,src:shapes[0],x:px,y:py,z:z*.073,size:q,seed:l,bright:map[k+1]/255})
 }
 return pts
}
function orbit(c,r,t,layer,id){
 const tilt=[-.38,.24,-.82,.69][id],flat=[.265,.365,.53,.50][id],radius=[.94,.812,.716,.675][id]*r
 c.save();c.rotate(tilt+sin(t*.19+id)*.054)
 const rand=random(370+id)
 const pos=(a,R=radius,Y=0)=>[R*cos(a),R*sin(a)*flat+Y]
 for(let j=0;j<(id===0?18:7);j++){
  const off=(rand()-.5)*r*(j%3===0?.15:.043),no=rand()*10
  const pts=[]
  for(let i=0;i<=90;i++){
   const a=i/90*PI+(layer?0:PI)
   pts.push(pos(a,radius+off,off*.38*sin(no+a*2+t*.32)))
  }
  line(c,pts,j===0?'#ffae587a':j%4===1?'#ff7e252e':'#ff992b10',j===0?.9:.55)
 }
 for(let i=0;i<(id===0?1180:540);i++){
  const a=(rand()*T+t*(.055+(i%5)*.015)*(id%2?1:-1)+T*100)%T
  const scatter=pow(rand(),4)
  const [x,y]=pos(a,radius+(rand()-.5)*scatter*r*.26,(rand()-.5)*scatter*r*.21)
  const size=rand()
  if((sin(a)>0)!==layer)continue
  c.globalAlpha=.24+.72*size
  c.fillStyle=palette[3+floor(size*7)]
  c.fillRect(x,y,size*1.55+.27,size*1.55+.27)
 }
 c.globalAlpha=1
 for(let i=0;i<(id<2?3:2);i++){
  const a=(t*(.25+.04*id)*(id%2?-1:1)+i*2.31+id*1.73+T*50)%T
  if((sin(a)>0)!==layer)continue
  const [X,Y]=pos(a)
  for(let n=0;n<24;n++){
   const b=a-(id%2?-1:1)*n*.018
   c.globalAlpha=(1-n/24)**2
   line(c,[pos(b),pos(b-(id%2?-1:1)*.018)],'#ffae4c',1.55)
  }
  c.globalAlpha=1
  flare(c,X,Y,r*(i===0?.009:.005))
 }
 c.restore()
}
export async function sculpture(canvas,drag){
 const icon=document.querySelector('.brand img')
 await icon.decode()
 const dots=points(icon),rand=random(943),dust=Array.from({length:480},()=>[rand(),rand(),rand(),rand()])
 let viewport,back,r,x,y,mobile,shape=0,changed=-10,turn=0,tilt=0,tx=0,ty=0,lastHit=-30,clock=0,held=false,start=0,base=0,first=0
 function resize(){
  viewport=surface(canvas)
  const bounds=canvas.getBoundingClientRect(),rect=drag.getBoundingClientRect()
  mobile=innerWidth<=760
  x=rect.left+rect.width*.5-bounds.left;y=rect.top+rect.height*.5-bounds.top
  r=mobile?min(rect.height*.74,rect.width*.675):min(rect.height*.777,rect.width*.715,565)
  if(back?.width!==round(viewport.w)||back?.height!==round(viewport.h))back=cosmos(round(viewport.w),round(viewport.h),x,y,r,mobile)
 }
 function choose(i){
  for(const p of dots)p.src=[p.x,p.y,p.z]
  shape=(i+3)%3;changed=clock
  document.getElementById('shapeName').textContent=['ARQ','Lattice','Helix'][shape]
  document.getElementById('shapeNumber').textContent='0'+(shape+1)
 }
 const shift=n=>choose(shape+n)
 function orient(v){
  tx=clamp(v,-1,1);drag.setAttribute('aria-valuenow',String(round(tx*60)))
 }
 drag.addEventListener('pointerdown',e=>{drag.setPointerCapture(e.pointerId);held=true;start=e.clientX;base=tx;first=clock})
 drag.addEventListener('pointermove',e=>{
  const rect=drag.getBoundingClientRect()
  orient(held?base+(e.clientX-start)/r*2:((e.clientX-rect.left)/rect.width-.5)*.41)
  ty=clamp((e.clientY-rect.top)/rect.height-.5,-.4,.4)*.6
 })
 drag.addEventListener('pointerup',e=>{if(held&&abs(e.clientX-start)<5&&clock-first<.42)lastHit=clock;held=false})
 drag.addEventListener('pointercancel',()=>{held=false;orient(0);ty=0})
 drag.addEventListener('pointerleave',()=>{if(!held){orient(0);ty=0}})
 drag.onkeydown=e=>{
  if(['ArrowLeft','ArrowRight','Home'].includes(e.key)){
   e.preventDefault();orient(e.key==='Home'?0:tx+(e.key==='ArrowLeft'?-.2:.2))
  }
 }
 resize()
 function render(t,still){
  clock=t
  const {c,w,h}=viewport
  c.drawImage(back,0,0,w,h)
  c.save();c.translate(x,y);c.globalCompositeOperation='lighter'
  const pulse=clamp((t-lastHit)/2.35),expand=sin(pulse*PI)
  glow(c,0,0,r*.91,'#b2490727')
  if(pulse<1&&!still){
   c.globalAlpha=(1-pulse)*.5
   c.beginPath();c.arc(0,0,r*(pulse*.9+.16),0,T);c.lineWidth=1.4;c.strokeStyle='#ffb651';c.stroke()
   c.globalAlpha=1
  }
  for(const [a,b,d,l] of dust){
   const q=(a+t*(.014+l*.017))%1,yy=(b-.5)*r*1.7+r*.06*sin(t*.5+a*10),xx=(q-.5)*r*2.76
   c.globalAlpha=(.58+.41*sin(t*1.5+a*200))*min(1,q*8,(1-q)*8)
   c.fillStyle=palette[round(d*8)];c.fillRect(xx,yy,1+l*1.5,1+l*1.5)
   if(d>.98)glow(c,xx,yy,l*10,'#ff932d99')
  }
  c.globalAlpha=1
  for(let i=0;i<4;i++)orbit(c,r,t,false,i)
  turn+=(tx-turn)*(still?1:.09);tilt+=(ty-tilt)*(still?1:.08)
  const phase=still?1:clamp((t-changed)/1.45)
  const swirl=sin(phase*PI)
  const a=turn+sin(t*.48)*.17+(shape===1?.57+t*.17:shape===2?t*.6:0)
  const b=tilt+cos(t*.46)*.064+(shape===1?.43:0)
  const ca=cos(a),sa=sin(a),cb=cos(b),sb=sin(b)
  const clusters=palette.map(()=>[])
  const scale=r*(shape===1?.84:1)
  for(const p of dots){
   const k=clamp(phase*1.36-p.seed*.36),f=k*k*(3-2*k),to=p.shapes[shape]
   const ripple=swirl*.19+expand*.034
   p.x=p.src[0]+(to[0]-p.src[0])*f
   p.y=p.src[1]+(to[1]-p.src[1])*f
   p.z=p.src[2]+(to[2]-p.src[2])*f
   const x=p.x+ripple*sin(p.seed*90+t*2),y=p.y+ripple*cos(p.seed*33+t*2),z=p.z
   const xx=x*ca+z*sa,zz=z*ca-x*sa
   const yy=y*cb-zz*sb,depth=zz*cb+y*sb,proj=scale/(1-depth*.38)
   const X=xx*proj,Y=yy*proj
   const shimmer=sin(t*2+p.seed*400)
   const light=sin(y*9+x*5+t*1.45)
   const bin=clamp(round((shape?3.9+depth*7:2.2+p.bright*4.3+z*27)+light*1.38+shimmer*1.38+p.size*1.77),0,10)
   const size=clamp(r/380,.58,1.35)*(.46+1.25*p.size*p.size)*(shape===1?.82:1)
   clusters[bin].push(X,Y,size)
   if(p.size>.992&&shimmer>.15)glow(c,X,Y,size*6,'#fd73165d')
   if(p.seed>.998&&shimmer>.6)flare(c,X,Y,size*1.45)
  }
  // Keep the core granular even where many projected points coincide.
  c.globalCompositeOperation='source-over'
  for(let j=0;j<clusters.length;j++){
   const list=clusters[j]
   c.fillStyle=palette[j];c.beginPath()
   for(let i=0;i<list.length;i+=3){
    const s=list[i+2]
    c.moveTo(list[i]+s,list[i+1]);c.arc(list[i],list[i+1],s,0,T)
   }
   c.fill()
  }
  c.globalCompositeOperation='lighter'
  for(let i=0;i<4;i++)orbit(c,r,t,true,i)
  c.restore()
  const fade=c.createLinearGradient(0,0,mobile?0:w,mobile?h:0)
  fade.addColorStop(0,'#080808')
  fade.addColorStop(mobile?clamp((y-r*.98)/h):.25,'#080808f0')
  fade.addColorStop(mobile?clamp((y-r*.48)/h):.57,'#08080800')
  c.fillStyle=fade;c.fillRect(0,0,w,h)
 }
 return {render,resize,shift,hit:()=>lastHit=clock}
}
export function model(canvas){
 let v,kind=0,dx=0,dy=0
 const seats=[true,true,true,true]
 const resize=()=>{v=surface(canvas)}
 resize()
 canvas.addEventListener('pointermove',e=>{
  const b=canvas.getBoundingClientRect()
  dx=(e.clientX-b.left)/b.width-.5;dy=(e.clientY-b.top)/b.height-.5
 })
 canvas.addEventListener('pointerleave',()=>dx=dy=0)
 function render(t){
  const {c,w,h}=v
  c.clearRect(0,0,w,h);c.save();c.translate(w*.5,h*.53)
  const r=min(w/565,h/360)
  c.scale(r,r)
  if(kind===0){
   const a=t*.26+dx*1.44,b=.49+sin(.4*t)*.2+dy
   const pos=(x,y,z)=>{
    const u=x*cos(a)+z*sin(a),d=z*cos(a)-x*sin(a)
    const v=y*cos(b)-d*sin(b),q=d*cos(b)+y*sin(b)
    const s=25/(1-q*.018)
    return [s*u,s*v,q]
   }
   for(let i=-4;i<=4;i++)for(let j=-4;j<=4;j++)for(let k=-4;k<=4;k++){
    const p=pos(i,j,k)
    const active=abs((t*3)%13-5-p[2])<.8
    c.globalAlpha=clamp(.55+p[2]/12,.16,1)
    const color=active?'#ffc3709c':'#ff9c4a35'
    if(i<4)line(c,[p,pos(i+1,j,k)],color)
    if(j<4)line(c,[p,pos(i,j+1,k)],color)
    if(k<4)line(c,[p,pos(i,j,k+1)],color)
    if(active)glow(c,p[0],p[1],7,'#ff9b289f')
    c.fillStyle=active?'#fff7de':'#ffb656';c.fillRect(p[0]-1.5,p[1]-1.5,3,3)
   }
  }else if(kind===1){
   const leaf=clamp(floor((dx+.5)*16),0,15)
   const node=(n,level)=>[((n+.5)/2**level-.5)*465,level*59-116]
   for(let l=4;l>=0;l--)for(let i=0;i<2**l;i++){
    const p=node(i,l),q=node(floor(i/2),l-1),selected=i===(leaf>>(4-l))
    if(l)line(c,[p,q],selected?'#ffbd67':'#6e4221',selected?2:1)
    if(l&&selected){
     const a=(t*.8)%1
     flare(c,p[0]+(q[0]-p[0])*a,p[1]+(q[1]-p[1])*a,3)
    }
    c.fillStyle=selected?'#ffb85a':'#ad652a';c.fillRect(p[0]-5,p[1]-5,10,10)
    if(selected)glow(c,p[0],p[1],23,'#ff971c6f')
   }
  }else{
   const count=seats.filter(Boolean).length
   const ink=count>=3?'#ffbf6a':'#d6c7bc'
   seats.forEach((on,i)=>{
    const x=(i-1.5)*113
    for(const sign of [-1,1]){
     const path=[]
     for(let n=0;n<=65;n++){
      const u=n/65
      path.push([x*(1-u)+sign*14*sin(12*u+t*2)*(1-u),58-u*123])
     }
     line(c,path,on?(sign===1?'#ffa448':'#ffdfb2'):'#504239',1.4)
     if(on){const p=path[floor((t*.53+i*.16)%1*65)];flare(c,...p,3)}
    }
    c.fillStyle=on?'#ffb45c':'#b5aaa2';c.textAlign='center';c.font='16px Plex';c.fillText(on?'2 / 2':'—',x,88)
   })
   glow(c,0,-74,52,'#ff8c2043')
   c.fillStyle=ink;c.fillRect(-9,-83,18,18)
   c.font='20px Space';c.textAlign='center';c.fillText(count>=3?'Quorum reached':'Waiting for votes',0,-114)
  }
  c.restore()
 }
 return {resize,render,seats,select:i=>kind=i}
}
