// Procedural pixel art. Coordinates here are display pixels, independent of the backing resolution.
const {sin,cos,PI,floor,abs,min,max}=Math,tau=PI*2
export const warm='#ffb461',cool='#bd9aff',green='#71edc0'
export function screen(canvas){
 const w=canvas.clientWidth,h=canvas.clientHeight,dpr=min(2,devicePixelRatio)
 if(!w||!h)return
 canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
 const c=canvas.getContext('2d')
 c.scale(dpr,dpr)
 return {c,w,h}
}
function rand(seed){
 return ()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
}
export function glow(c,x,y,r,color){
 const g=c.createRadialGradient(x,y,0,x,y,r)
 g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00')
 c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2)
}
export function star(c,x,y,k,color){
 c.fillStyle=color
 x=Math.round(x);y=Math.round(y)
 c.fillRect(x-k/2,y-k*2.5,k,k*5);c.fillRect(x-k*2.5,y-k/2,k*5,k)
 c.fillRect(x-k*1.5,y-k*1.5,k*3,k*3)
 c.fillStyle='#ffeede';c.fillRect(x-k/2,y-k/2,k,k)
}
export function routeLine(c,points,color,size=1){
 c.strokeStyle=color;c.lineWidth=size;c.beginPath()
 for(const [x,y] of points)c.lineTo(x,y)
 c.stroke()
}
// Two bridge companions. Each row defines the pixel contour and its bevel.
export function ghost(c,x,y,u,side,t,kick=0){
 const right=side===1
 const palette=right?['#412181','#7240ce','#9361ed','#b789ff','#d7b6ff','#f7e8ff','#ff8fcc']:['#9e332c','#de5034','#ff783f','#ffac54','#ffdb80','#fff2c7','#fa6b68']
 const phase=t*2.4+side*1.7
 const edge=[6,4,3,2,1,1,0,0,0,0,0,0,0,0,0,0]
 const bob=sin(phase)*u*.7-kick*u*2
 c.save();c.translate(Math.round(x),Math.round(y+bob));c.scale(right?-1:1,1)
 const a=-9*u
 function px(i,j,w,h,color){
  c.fillStyle=typeof color==='number'?palette[color]:color
  const x=Math.round(a+i*u),y=Math.round(a+j*u)
  c.fillRect(x,y,Math.round(a+(i+w)*u)-x,Math.round(a+(j+h)*u)-y)
 }
 const eye='#24152f'
 for(let j=0;j<edge.length;j++){
  const l=edge[j],n=18-2*l
  px(l,j,n,1,1)
  px(l,j,n-1,1,2)
  if(j<15)px(l,j,n-(j<4?1:2),1,3)
  if(j<7)px(l,j,j<3?n-2:1,1,4)
  if(j===0)px(l,j,n,1,5)
 }
 px(1,6,1,7,4);px(0,7,1,7,3);px(3,3,3,1,5);px(2,4,2,1,5);px(2,5,1,1,5);px(7,1,5,1,4)
 for(let i=0;i<18;i++){
  const size=Math.round((1+cos((i+phase*.7)*1.15))*1.3)
  px(i,15,1,1+size,1)
  if(size)px(i,15,1,size,2)
  if(size>1&&i<15)px(i,15,1,1,3)
 }
 // Short sleeves, one raised towards the other network.
 const wave=Math.round(sin(phase)*.6+2*kick)
 px(-1,10,2,4,2);px(-2,11,2,2,4);px(-1,10,2,2,3)
 px(16,9-wave,3,4,2);px(18,8-wave,2,4,2);px(17,8-wave,2,3,3);px(18,8-wave,2,1,4)
 const blink=(t+side*2)%4.8<.14
 for(const i of [6,13]){
  if(blink||kick>.63){px(i,8,2,1,eye);px(i-.5,9,.5,1,eye);px(i+2,9,.5,1,eye)}
  else{px(i,7,2,4,eye);px(i,7,1,1,'#fff7ee')}
 }
 px(4,11,2,1,6);px(15,11,2,1,6);px(9,11,1,1,eye);px(12,11,1,1,eye);px(10,12,2,1,eye)
 if(right){
  px(1,2,2,2,0);px(3,1,2,2,0);px(5,0,9,1,0);px(14,1,2,2,0)
  px(3,0,2,1,2);px(5,-1,9,1,3);px(14,0,2,1,2);px(16,2,1,3,1)
  px(0,4,2,4,0);px(-1,7,5,5,0);px(-2,8,5,3,1);px(-1,7,3,4,2);px(-1,8,2,2,'#78fbef')
  px(2,12,1,1,0);px(3,13,4,1,0);px(7,12,2,2,0);px(8,12,1,1,'#9dfff2')
 }else{
  px(-1,6,1,2,4);px(0,4,1,2,4);px(1,3,1,1,5)
  // Floating gold halo
  const h=-3+Math.round(.65*sin(t*2))
  px(3,h,2,1,4);px(5,h-1,8,1,4);px(13,h,2,1,4);px(5,h+1,8,1,3);px(6,h-1,3,1,5)
 }
 c.restore()
}
function terrain(w,h){
 const layer=document.createElement('canvas');layer.width=w;layer.height=h
 const c=layer.getContext('2d'),r=rand(25),horizon=floor(h*.80)
 const sky=c.createLinearGradient(0,0,0,horizon)
 sky.addColorStop(0,'#0c0a15');sky.addColorStop(.58,'#130f21');sky.addColorStop(1,'#322044')
 c.fillStyle=sky;c.fillRect(0,0,w,h)
 glow(c,w*.11,horizon,w*.34,'#f96c463e');glow(c,w*.89,horizon,w*.35,'#995cff47')
 for(let i=0;i<w*h/1700;i++){
  const x=floor(w*r()),y=floor(horizon*r()),s=r()<.86?1:2
  c.globalAlpha=.11+.44*r();c.fillStyle=r()>.4?'#d2bbff':'#ffe8e0';c.fillRect(x,y,s,s)
 }
 c.globalAlpha=1
 for(let layer=0;layer<3;layer++){
  const size=3+layer, ridge=[],step=layer===2?14:9
  let prev=r()
  for(let j=0;j<w/step+2;j++){prev=.57*prev+.43*r();ridge.push(prev)}
  for(let x=0;x<w;x+=size){
   const p=x/w,edge=abs(.5-p)*2
   const y=horizon-h*(.024+.13*edge+.041*sin(x/51+2*layer)+.024*sin(x/28+layer)+.18*(ridge[floor(x/step)]-.5)-layer*.051)
   const top=min(horizon,Math.round(y/size)*size)
   c.fillStyle=['#382744','#241c35','#151226'][layer];c.fillRect(x,top,size,horizon-top+1)
   c.fillStyle=p<.5?'#ff955e':'#ba8aff'
   c.globalAlpha=.055+r()*.16;c.fillRect(x,top,size,size)
   c.globalAlpha=.09
   for(let i=0;i<3;i++)if(r()<.45)c.fillRect(x,top+floor(6*r())*size,size,size)
   c.globalAlpha=1
  }
 }
 const g=c.createLinearGradient(0,horizon,0,h)
 g.addColorStop(0,'#211731');g.addColorStop(1,'#0b0912');c.fillStyle=g;c.fillRect(0,horizon,w,h)
 for(let x=-2*w;x<=3*w;x+=max(50,w/21))routeLine(c,[[w/2+(x-w/2)*.19,horizon],[x,h]],'#9864d02b')
 for(let i=0;i<13;i++){
  const y=horizon+(h-horizon)*(i/13)**2.35
  routeLine(c,[[0,y],[w,y]],'#ac7cec28')
 }
 return layer
}
function portal(c,x,y,s,side,t,active){
 const accent=side?cool:warm,r=rand(side+42),core=side?'#9454ff':'#ff732c'
 const w=s*2.08
 glow(c,x,y-s*.5,s*2.4,core+(active?'3e':'27'))
 c.save();c.translate(x,y);c.scale(1,.22)
 glow(c,0,0,w*1.42,core+'bb')
 for(let i=0;i<6;i++){
  c.beginPath();c.arc(0,0,w*(.58+i*.08),0,tau)
  if(!i){c.fillStyle='#110e20';c.fill()}
  c.lineWidth=i===1?6:2;c.strokeStyle=accent+(i===1?'d0':'5c');c.stroke()
 }
 for(let i=0;i<14;i++){
  const a=r()*tau+t*(.4+r())*(i%2?1:-1)
  c.beginPath();c.arc(0,0,w*(.59+r()*.53),a,a+.12+r()*.67)
  c.lineWidth=1+r()*6;c.strokeStyle=i%4?accent:'#fff3dd';c.stroke()
 }
 c.restore()
 for(let i=0;i<67;i++){
  const a=r()*tau,d=w*(.54+r()*.51),u=(r()+t*(r()*.42+.11))%1
  const xx=x+cos(a)*d,yy=y+sin(a)*d*.2-u*u*s*2.35
  c.globalAlpha=(1-u)*.81;c.fillStyle=i%4?accent:'#fff'
  const k=1+r()*2.3;c.fillRect(xx,yy,k,k*(1+r()*2.5))
 }
 c.globalAlpha=1
}
export function cosmos({c,w,h},t,out,phase,hover,back){
 const mobile=w<=760
 const half=(w-460)*.5
 const s=mobile?24:min(91,half*.188,h*.119)
 const x=mobile?w*.217:half*.51
 const y=mobile?72:h*.555
 if(!back.layer)back.layer=terrain(w,h)
 c.drawImage(back.layer,0,0)
 const r=rand(249)
 for(let i=0;i<w*h/14600;i++){
  const x=r()*w,y=r()*h*.76,a=.55+.45*sin(1.7*t+r()*tau)
  c.globalAlpha=.3+a*.7
  star(c,x,y,.7+r()*1.55+a*.42,i%3?cool:warm)
 }
 c.globalAlpha=1
 for(let i=0;i<3;i++){
  const k=(t*.098+i*.363)%1
  const x=(i===0?.32:i===1?1.11:.87)*w-k*w*.38,y=h*(i===0?.02:.06)+k*h*.28
  c.globalAlpha=.62*sin(k*PI)**6
  for(let j=0;j<23;j++){c.fillStyle=i%2?cool:warm;c.fillRect(Math.round(x+j*3),Math.round(y-j*1.5),3,2);c.globalAlpha*=.87}
 }
 c.globalAlpha=1
 // A travelling, deforming lattice. Direction follows the active route.
 const rows=7,dist=mobile?8:12,span=mobile?w-2*x:half-x
 for(let side=0;side<(mobile?1:2);side++){
  const left=side?w-x:x,sign=side?-1:1,color=side?cool:warm
  const count=Math.ceil(span/dist)+2
  const dir=out===Boolean(side)?1:-1
  const grid=[]
  for(let i=0;i<=count;i++){
   const u=i/count,xx=left+sign*span*u
   const amp=(mobile?15:s*.62)*sin(PI*u)
   grid[i]=[]
   for(let j=0;j<rows;j++){
    const yy=y-(mobile?21:s*.94)+amp*(sin(u*5-t*dir+j*.4)*.5+(j-3)/3)
    grid[i].push([xx,yy])
    if(i>0){
     routeLine(c,[grid[i-1][j],[xx,yy]],color+'42')
     if(j)routeLine(c,[grid[i-1][j-1],[xx,yy],grid[i][j-1]],color+'23')
    }
    c.fillStyle=color+'94';c.fillRect(xx-1,yy-1,2,2)
   }
  }
  for(let a=0;a<4;a++){
   let u=(t*(phase ? .53 : .25)+a*.25)%1
   if(dir===-1)u=1-u
   const p=u*count,i=floor(p),j=(2*a)%7
   const [X,Y]=grid[i][j],[xx,yy]=grid[min(count,i+1)][j]
   const px=X+(xx-X)*(p-i),py=Y+(yy-Y)*(p-i)
   glow(c,px,py,14,color+'9a');c.fillStyle='#fff2de';c.fillRect(px-2,py-2,4,4)
  }
 }
 for(let side=0;side<2;side++){
  const cx=side?w-x:x,active=Boolean(side)===out,accent=side?cool:warm
  const kick=max(0,1-(t-hover.click[side])/1.25)
  const over=abs(hover.x-cx)<s*1.35&&abs(hover.y-y+s)<s*1.65
  portal(c,cx,y,s,side,t,active)
  ghost(c,cx,y-1.33*s,s/11.9,side,t,max(kick,over?.48:0))
  for(let j=0;j<7;j++){
   const angle=j*2.38+t*.15,rad=s*(1.42+sin(j*16)*.28+(kick?1-kick:0))
   star(c,cx+cos(angle)*rad,y-s*1.57+sin(angle)*rad*.75,(1.6+.65*cos(t*2+j*31))*min(s/58,1.55),j%3?accent:'#fff4ce')
  }
  if(mobile)continue
  c.textAlign='center';c.font='500 12px Mono, monospace';c.fillStyle=accent
  const name=side?'A R Q':'R O B I N H O O D'
  c.fillText(name,cx,y+.63*s+16)
  const d=c.measureText(name).width*.5+14
  for(const sign of [-1,1]){
    c.fillStyle=accent+'88';c.fillRect(cx+sign*d-1,y+.63*s+10,3,3)
  }
 }
}
