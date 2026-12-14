import {color} from './kinds.mjs'
const TAU=2*Math.PI, {sin,cos,abs,pow,exp}=Math
const noise=n=>{const x=sin(n*12.9898+78.233)*43758.5453;return x-Math.floor(x)}
const stars=Array.from({length:460},(_,i)=>[noise(i+90),noise(i*3),noise(i*11)])
const grid=[]
for(let i=-10;i<=10;i++)for(let j=-10;j<=10;j++)for(let k=-10;k<=10;k++){
  const edge=(abs(i)===10)+(abs(j)===10)+(abs(k)===10)
  if(edge||!(i%4||j%4||k%4))grid.push([i/10,j/10,k/10,edge,noise(grid.length),noise(grid.length*7)])
}
const unit=x=>Math.min(1,Math.max(0,x))
export function createLattice(canvas){
  const ctx=canvas.getContext('2d',{alpha:true})
  let lastSize='',h,w,dpr,bg,key='',px=0,py=0
  const track=e=>{
    const box=canvas.getBoundingClientRect()
    px=(e.clientX-box.left)/box.width-.5;py=(e.clientY-box.top)/box.height-.5
  }
  canvas.addEventListener('pointermove',track)
  canvas.addEventListener('pointerleave',()=>{px=py=0})
  return function render(kind,seconds,progress=1,burst=0,channels=2,signers=[]){
    if(!ctx||!canvas.clientWidth||!canvas.clientHeight)return
    const size=[canvas.clientWidth,canvas.clientHeight,devicePixelRatio].join('/')
    if(size!==lastSize){
      lastSize=size;dpr=Math.min(devicePixelRatio,2)
      w=canvas.clientWidth;h=canvas.clientHeight
      canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
      ctx.setTransform(dpr,0,0,dpr,0,0);key=''
    }
    const ink=color(kind),cx=w*.5,cy=h*.49,s=Math.min(w*.182,h*.304),t=seconds
    if(key!==ink){
      key=ink;bg=ctx.createRadialGradient(cx,cy,0,cx,cy,s*2.25)
      bg.addColorStop(0,ink+'29');bg.addColorStop(.48,ink+'0e');bg.addColorStop(1,ink+'00')
    }
    ctx.clearRect(0,0,w,h)
    ctx.globalAlpha=1;ctx.fillStyle=bg;ctx.fillRect(0,0,w,h)
    function dot(x,y,r,a,shade=ink){
      ctx.globalAlpha=unit(a);ctx.fillStyle=shade
      ctx.fillRect(cx+x*s-r/2,cy+y*s-r/2,r,r)
    }
    for(const [u,v,r] of stars)dot((u-.5)*w/s,(v-.5)*h/s,1.6,.15+r*.32*sin(3*t+v*22))
    // Graduated orbital tracks. Four bright pulses travel along the ellipses.
    for(let i=0;i<3;i++){
      const a=(i-1)*.32-.17,rx=2.18+i*.195,ry=.54+i*.105
      ctx.beginPath();ctx.ellipse(cx,cy,rx*s,ry*s,a,0,TAU)
      ctx.globalAlpha=i===1?.32:.18;ctx.lineWidth=.7;ctx.strokeStyle=ink;ctx.stroke()
      for(let j=0;j<112;j++){
        const theta=i+t*(i===1?-.7:.42)+j*TAU/112
        const x=rx*cos(theta),y=ry*sin(theta)
        dot(x*cos(a)-y*sin(a),x*sin(a)+y*cos(a),j%28===0?3.5:1.4,.12+.8*pow(j%28/28,5))
      }
    }
    const yaw=.67+sin(t*.55)*.19+px*.46,pitch=-.47+.085*cos(t*.66)+py*.38
    const ca=cos(yaw),sa=sin(yaw),cb=cos(pitch),sb=sin(pitch)
    const pulse=1+.12*burst
    function project(x,y,z,r,a,shade){
      const u=x*ca-z*sa,v=x*sa+z*ca,depth=v*cb+y*sb
      const p=.735*pulse/(1-.09*depth)
      dot(u*p,(y*cb-v*sb)*p,r*p*1.38,a*unit(.73+depth*.24),shade)
    }
    // Each activity has its own particle trajectory in the same 3D coordinate system.
    for(const [x,y,z,edge,u,v] of grid){
      const grow=unit((progress*.9+.1-u*.69-v*.1)*5),load=1-grow
      let X=x,Y=y,Z=z,hot=0,alpha=1
      const phase=TAU*v+t,layer=(y+1)/2
      switch(kind){
        case 'transfer-batch':{
          const lanes=Math.max(1,Math.min(3,channels))
          const row=Math.min(lanes-1,Math.floor((y+1)*.5*lanes))
          Y+=(row-(lanes-1)/2)*(.14+.085*sin(3*t))
          hot=exp(-35*pow(x+1.3-(t*1.1+row*.47)%2.6,2))
          break
        }
        case 'transfer': X+=.26*Math.sign(x)*pow(sin(t*2),2);hot=pow(Math.max(0,cos(5*x-5*t)),8);break
        case 'gpt2-inference':{
          const n=Math.round((x+1)*5.5)
          hot=exp(-.62*pow(n-(t*6%15)+1,2))
          X=(n-5.5)*.224;Y*=.82+hot*.48;Z*=.78+hot*.36
          alpha=.47+hot*.72;break
        }
        case 'qwen-step':{
          const col=Math.round((x+1)*9.5),lane=Math.floor(u*4)
          const a=lane*TAU/4+t*1.4+col*.28
          hot=exp(-.7*pow(col-t*4%24+2,2))
          X=(col-9.5)*.144
          Y=(.73+.16*y+.3*hot)*cos(a)
          Z=(.73+.16*z+.3*hot)*sin(a)
          alpha=.47+hot*.68
          break
        }
        case 'gemma-weights': case 'phi-weights': case 'qwen-model':{
          const slab=Math.round((z+1)*8)
          hot=exp(-.9*pow(slab-t*3%20+2,2))
          X*=.9+.27*hot;Y*=.9+.27*hot;Z=(slab-8)*.16
          break
        }
        case 'model-events': case 'qwen':{
          const b=phase%TAU+t*1.3+y*3+(u>.5?Math.PI:0)
          const blend=.32+.19*sin(y*4+t*2)
          X=x*(1-blend)+1.22*cos(b)*blend;Z=z*(1-blend)+1.22*sin(b)*blend
          Y*=1.12;hot=pow(.5+.5*cos(6*y+t*4),5);break
        }
        case 'gpt2-archive': Y=1.3*Math.round(y*6)/6;hot=unit(1-abs(1+y-(t*1.5%2.5))*6);X+=hot*.24;break
        case 'evm': X=x*cos(y*t*.6%TAU)-z*sin(y*t*.6%TAU);Z=z*cos(y*t*.6%TAU)+x*sin(y*t*.6%TAU);hot=pow(abs(cos(5*y-t*3)),6);break
        case 'wgh0st-deposit':
        case 'wgh0st-burn':{
          const a=kind==='wgh0st-deposit'?1:-1
          const m=(v+t*.48)%1
          X=x*.48+a*(m*3.6-1.8);Y=y*(.3+.8*abs(2*m-1));Z=z*.76
          hot=pow(1-abs(2*m-1),3);break
        }
        case 'wgh0st-transfer':Y+=.37*sin(3*x-t*4);Z*=.8;hot=.5+.5*sin(x*3-t*4);break
        case 'register':
        case 'wgh0st-register':{
          const b=(kind==='register'?1:-1)*phase+y*7
          X=cos(b)*(.88+.14*x);Z=sin(b)*(.88+.14*x);Y=1.23*y
          hot=pow(abs(cos(b+t)),12);break
        }
        case 'rotate':X=x*cos(t)-y*sin(t);Y=x*sin(t)+y*cos(t);Z=z*.62;hot=abs(x*y);break
        case 'deploy':Y=y-.38*pow(layer,3)*sin(t*3);hot=pow(.5+.5*cos(t*3+4*y),6);break
        case 'call':Z=z+.39*cos(x*2+y*2-t*3);hot=pow(abs(cos(x+y-t*2)),6);break
        case 'bond':
        case 'unbond':{
          const m=kind==='bond'?1-t%2/2:t%2/2
          X=x*.58+Math.sign(x)*m;Y=y*.84;hot=1-m;break
        }
        case 'evidence':X=x*.57+Math.sign(y)*.48*sin(t*4);hot=pow(abs(sin(4*t)),6);break
        case 'empty':alpha=edge>1?1:.15;hot=edge>1?.35:0;break
        default:hot=pow(abs(sin(y*2+t)),8)
      }
      const spread=load*(.6+v*1.6)
      X+=cos(phase)*spread;Z+=sin(phase)*spread;Y-=load*(u-.45)*2
      const light=(edge>=2?.96:edge===1?.36+v*.48:.21)+hot*.48
      project(X,Y,Z,Math.max(1,s/62)*(1+hot*.63+(edge>1?.46:0)),light*alpha*(1-.64*load),hot>.66||edge>1?'#fff4dc':ink)
    }
    // Transfer trails, the receipt tree and transformer pulses stay legible on small screens.
    if(kind==='transfer'||kind==='transfer-batch'||kind==='wgh0st-transfer'||kind==='qwen'){
      const lanes=kind==='qwen'?4:Math.min(3,Math.max(1,channels))
      for(let lane=0;lane<lanes;lane++)for(let i=0;i<85;i++){
        const f=(1+t*.44+lane*.31-i*.0026)%1,x=(f-.5)*5.5
        const y=kind==='qwen'?sin(f*7+lane*1.57+t)*1.24:(lane-(lanes-1)*.5)*.58+.13*sin(f*6+t)-x*.16
        dot(x,y,1.1+2*(1-i/85),pow(1-i/85,1.7),i<8?'#fff':ink)
      }
    }
    // A pair of wavefronts converges for each recorded Category 5 vote.
    for(const seat of signers){
      const slots=signers.some(i=>i>=4)?12:4
      const angle=TAU*(seat+.5)/slots-.27+.1*sin(t)
      const radius=1.82+.05*cos(t*2+seat)
      const x=radius*cos(angle),y=radius*.79*sin(angle)
      for(let j=0;j<32;j++){
        const q=j/32,d=.105+.06*burst
        dot(x+d*cos(q*TAU),y+d*sin(q*TAU),1.8,.4+.36*cos(4*t-q*TAU))
        if(burst)for(const side of [-1,1]){
          const f=unit(1-burst*1.45+.62-q*.24)
          const arc=side*.19*sin(f*Math.PI)*sin(f*8+q)
          dot(x*(1-f)+arc*sin(angle),y*(1-f)-arc*cos(angle),2.7,burst*(1-q),'#fff')
        }
      }
      dot(x,y,3.8,.9,'#fff')
    }
    if(burst)for(let i=0;i<180;i++){
      const a=i*TAU/180,r=1.05+(1-burst)*(1+noise(i)*1.3)
      dot(cos(a)*r,sin(a)*r*.6,2.3,burst)
    }
    ctx.globalAlpha=1
  }
}
