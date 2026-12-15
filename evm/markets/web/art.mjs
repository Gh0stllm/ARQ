export function illustrate(dex){
 const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d')
 if(!ctx)return ()=>{}
 const control=document.getElementById('motion'),pref=matchMedia('(prefers-reduced-motion: reduce)')
 let t=0,prev=0,frame,visible=true,paused=pref.matches,seed=0,depth=0
 const {sin,cos,PI}=Math
 function render(){
  const ratio=Math.min(2,devicePixelRatio),w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)return
  if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
   canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio)
  }
  const k=Math.min(w/540,h/272)
  ctx.setTransform(ratio*k,0,0,ratio*k,canvas.width/2,canvas.height/2)
  ctx.clearRect(-w/k,-h/k,2*w/k,2*h/k)
  const tint=dex?'#79ffd5':'#ffa536'
  const glow=ctx.createRadialGradient(0,0,2,0,0,137)
  glow.addColorStop(0,tint+'26');glow.addColorStop(1,tint+'00')
  ctx.fillStyle=glow;ctx.fillRect(-175,-144,350,288)
  function dot(x,y,r,a,c=tint){
   ctx.globalAlpha=a;ctx.fillStyle=c;ctx.beginPath();ctx.arc(x,y,r,0,PI*2);ctx.fill()
  }
  for(let i=0;i<165;i++)dot(sin(i*34)*268,cos(i*i)*122,.7,.35+.25*sin(i+t))
  if(!dex){
   // A rotating, reeded coin. Every ticker gets a different matrix on the face.
   const angle=.43*sin(t*.9)+.42
   for(let j=0;j<6;j++){
    const z=(j-2.5)*4
    for(let i=0;i<112;i++){
     const a=i*PI/56+t*.11,x=cos(a)*91
     dot(x*cos(angle)+z*sin(angle),sin(a)*91-.17*x,1.4,.31+.63*j/6)
    }
   }
   for(let i=-10;i<=10;i++)for(let j=-10;j<=10;j++){
    if(i*i+j*j>100)continue
    const active=sin(Math.abs(i)*7+j*13+seed)*cos(j*4+seed)>.27
    dot(i*7*cos(angle)+10*sin(angle),j*7-.17*i*7,active?2.6:1,active?.88:.21,active?'#ffdd98':tint)
   }
   for(let j=0;j<3;j++)for(let i=0;i<236;i++){
    const a=i*PI/118+t*(.24+j*.09),x=(214+j*14)*cos(a),y=(34+j*8)*sin(a)-x*.31
    if(sin(a)<0&&x*x+y*y<8500)continue
    dot(x,y,i===0?3.8:1,i===0?.98:.35+.16*sin(i*.08))
   }
  }else{
   for(let row=0;row<32;row++){
    const phase=t*.9+row*.13+seed
    for(let i=0;i<=126;i++){
     const x=i/126,y=135/(1+5*x)-78
     const v=sin(x*9+phase)*21+cos(x*3-phase)*15
     const crest=(x-t*.15+row*.002+1024)%1
     dot(x*476-238,(row-15.5)*3.1+v+y*(1-depth),crest<.025?2:1.15,.38+.54*sin(row*PI/32),crest<.025?'#edfff9':tint)
    }
   }
  }
 }
 function tick(ms){
  if(paused||!visible||document.hidden)return
  if(ms-prev>=40){t+=Math.min(.1,(ms-prev)*.001);prev=ms;render()}
  frame=requestAnimationFrame(tick)
 }
 function update(){
  cancelAnimationFrame(frame);control.textContent=paused?'Play motion':'Pause motion'
  render();if(!paused)frame=requestAnimationFrame(tick)
 }
 control.onclick=()=>{paused=!paused;update()}
 pref.onchange=()=>{paused=pref.matches;update()}
 new ResizeObserver(update).observe(canvas)
 new IntersectionObserver(([e])=>{visible=e.isIntersecting;update()}).observe(canvas)
 document.addEventListener('visibilitychange',update)
 return (ticker,reserve)=>{seed=[...ticker].reduce((s,c)=>s*31+c.charCodeAt(0),0)%71;depth=Math.min(.65,Number(reserve)/2e11);update()}
}
