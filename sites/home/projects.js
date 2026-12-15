// Draw only visible tiles. A page check never indicates liquidity or inference capacity.
const cards=[...document.querySelectorAll('.tile')]
let block=null,fresh=false,states={},active=new Set(),frame,last=0
const still=()=>document.documentElement.classList.contains('still')
function labels(){
 for(const card of cards){
  const key=card.dataset.page,up=states[key]===true
  card.toggleAttribute('data-up',up)
  let value=up?'Page online':'Unverified'
  if(up&&fresh&&key==='explorer')value='Block #'+block.height.toLocaleString('en-US')
  if(up&&fresh&&key==='explorer/validators')value=block.seats.length+' in certificate'
  card.querySelector('small').textContent=value
 }
}
export function onBlock(latest,live){
 block=latest;fresh=live
 labels();if(still())paint()
}
let checking=false
async function check(){
 if(checking||document.hidden)return
 checking=true
 try{
  const res=await fetch('/app-status',{signal:AbortSignal.timeout(8000)})
  const data=await res.json()
  if(!res.ok||Math.abs(Date.parse(res.headers.get('Date'))-data.checkedAt)>120000||!Number.isFinite(data.checkedAt))throw Error()
  states=data.pages||{}
 }catch{states={}}
 finally{checking=false;labels()}
}
function paint(time=0){
 const t=still()?1.4:time/1000
 for(const el of active){
  const i=cards.indexOf(el),canvas=el.querySelector('canvas'),c=canvas.getContext('2d')
  if(!c)continue
  c.setTransform(2,0,0,2,420,156);c.clearRect(-210,-78,420,156)
  c.fillStyle=c.strokeStyle=el.dataset.color
  function dot(x,y,r=1,a=1){c.globalAlpha=a;c.beginPath();c.arc(x,y,r,0,6.284);c.fill()}
  function line(points,a=1,w=1){
   c.globalAlpha=a;c.beginPath();c.lineWidth=w
   for(const p of points)c.lineTo(...p)
   c.stroke()
  }
  const {sin,cos,PI}=Math,tau=PI*2
  if(i===0){
   // A fan of three cards etched with a fine guilloché pattern.
   for(let k=2;k>=0;k--){
    c.save();c.translate(0,13-k*9);c.rotate((k-1)*(.25+.07*sin(t)))
    c.beginPath();c.roundRect(-60,-34,120,68,9);c.globalAlpha=1
    c.fillStyle='#20190f';c.fill();c.stroke();c.fillStyle=c.strokeStyle
    for(let j=0;j<14;j++){
     const pts=[]
     for(let x=-55;x<=55;x+=2)pts.push([x,12+sin(x/19+j*.14+t)*9+j*.84])
     line(pts,.65,.8)
    }
    for(let j=0;j<5;j++)dot(-44+j*5,-19,1.5)
    c.restore()
   }
  }else if(i===1){
   for(let j=-4;j<=4;j++){
    const pts=[]
    for(let k=0;k<=80;k++){
     const x=k/80,y=sin(x*PI)*(j*5+12*sin(x*tau+t))
     pts.push([x*164-82,y])
    }
    line(pts,.32);dot(...pts[Math.floor((t*.45+j*.13+20)%1*80)],1.8)
   }
   for(const side of [-1,1]){
    const pixels=[126,255,255,219,219,255,231,255,165]
    pixels.forEach((row,y)=>{for(let x=0;x<8;x++)if(row>>x&1)dot(side*109+(x-3.5)*5,(y-4)*5+6*sin(t*2+side),2)})
   }
  }else if(i===2||i===5){
   for(let j=0;j<16;j++){
    const a=t*.32+j*.03,h= i===2 ? 56 : 67*(1-Math.abs(j/7.5-1))
    const pts=Array.from({length:5},(_,k)=>[h*cos(a+k*PI/2),h*.4*sin(a+k*PI/2)+5*(j-7.5)])
    line(pts,.28+.6*(.5+.5*cos(t*3-j*.45)))
    for(const p of pts)dot(...p,1.3)
   }
  }else if(i===3){
   for(const side of [-1,1])for(let j=0;j<15;j++){
    const pts=[]
    for(let k=0;k<=38;k++){
     const x=k/38
     pts.push([side*(x*78+1),j*5-24-sin(x*2.6)*(16+6*sin(t+side+j*.12))])
    }
    line(pts,.42+.43*cos(t-j*.34));dot(...pts[38],1.3)
   }
  }else if(i===4){
   for(let j=0;j<12;j++){
    const a=tau*j/12-PI/2,x=87*cos(a),y=53*sin(a)
    const lit=fresh&&block.seats.includes(j)
    line([[0,0],[x,y]],lit?.43:.12)
    dot(x,y,8,lit?.16:.04);dot(x,y,3.5,lit?1:.23)
    if(lit){const k=(t*.65+j/12)%1;dot(x*k,y*k,1.6)}
   }
   dot(0,0,6)
  }else if(el.dataset.page==='launch'){
   for(let j=0;j<6;j++)for(let k=0;k<90;k++){
    const a=t*.18+k*tau/90
    dot(cos(a)*48*(.74+.22*sin(t))+(j-2.5)*3,sin(a)*51+cos(a)*9,1.2,.33+j*.13)
   }
   for(let j=0;j<3;j++)for(let k=0;k<162;k++){
    const a=k*tau/162+t*(j+1)*.38,x=(115+j*15)*cos(a)
    if(sin(a)>0||Math.abs(x)>46)dot(x,sin(a)*22-x*.32,k?1:3,k?.55:1)
   }
  }else if(el.dataset.page==='dex'){
   for(let j=0;j<23;j++)for(let k=0;k<98;k++){
    const x=k/98,y=19*sin(x*9+t+j*.15)+12*cos(x*4-t)+43/(x*4+1)-23
    dot(x*317-157,y+(j-11)*2.1,1,.55+.35*sin(t*3-x*9))
   }
  }else{
   // One moving harmonic curve for each model, with a luminous travelling crest.
   for(let j=0;j<13;j++){
    const pts=[]
    for(let k=0;k<=112;k++){
     const a=k/112*tau,u=a*(2+(i*3)%7)+j*.096+t*.56+i*.39,r=1+.33*sin((3+i%5)*a+t+j*.071)
     const x=96*(i%2?cos(a)*r:sin(u)),y=43*(i%2?sin(u):cos(a*(1+i%3)+j*.07+i*.52)*r)
     pts.push([x,y])
    }
    line(pts,.29+.38*sin(PI*j/13),1.15)
    dot(...pts[Math.floor((t*.14+j*.02)%1*112)],1.7)
   }
  }
 }
}
function animate(t){
 frame=0
 if(!active.size||document.hidden||still())return
 if(t-last>55){paint(t);last=t}
 frame=requestAnimationFrame(animate)
}
function wake(){
 if(still())paint()
 else if(!frame)frame=requestAnimationFrame(animate)
}
const watcher=new IntersectionObserver(entries=>{
 for(const e of entries)if(e.isIntersecting)active.add(e.target);else active.delete(e.target)
 wake()
})
for(const el of cards){
 el.dataset.color=getComputedStyle(el).getPropertyValue('--accent').trim()
 const canvas=el.querySelector('canvas');canvas.width=840;canvas.height=312
 watcher.observe(el)
 el.onpointermove=e=>{
  if(still())return
  const r=el.getBoundingClientRect()
  el.style.setProperty('--x',e.clientX-r.left+'px');el.style.setProperty('--y',e.clientY-r.top+'px')
 }
}
new MutationObserver(wake).observe(document.documentElement,{attributes:true,attributeFilter:['class']})
document.addEventListener('visibilitychange',()=>{if(!document.hidden){wake();check()}})
check();setInterval(check,60000)
