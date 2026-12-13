// Illustration only: deterministic positions have no relationship to chain data.
const clamp = x => Math.min(1, Math.max(0,x));
const mix = (a,b,t) => a+(b-a)*t;
const smooth = t => t*t*(3-2*t);
const grain = n => {const x=Math.sin(n*127.1+31.7)*43758.5453;return x-Math.floor(x);};
const lattice=[];
for(let y=4;y>=-4;y--)for(let x=-4;x<=4;x++)for(let z=-4;z<=4;z++) {
  if(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))!==4)continue;
  const i=lattice.length;
  lattice.push({x:x/4,y:y/4,z:z/4,r:grain(i*3),a:grain(i*5)*Math.PI*2,g:grain(i*7),order:(4-y)+grain(i*11)});
}
lattice.sort((a,b)=>a.order-b.order);

export function createLattice(canvas) {
  const ctx=canvas.getContext('2d');
  return ({progress=0, land=0, open=0, time=0, kind=null}={})=>{
    if(!ctx)return;
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
      canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    }
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    const s=Math.min(w*.134,h*.225), cx=w*.5, floor=h*.78;
    const cy=floor-s*1.28-(1-land)*s*.24;
    const alpha=1-open*.36, t=time/1000;
    for(let i=-11;i<=11;i++) for(let j=-8;j<=8;j++){
      const fade=Math.max(0,1-Math.hypot(i/12,j/9));
      ctx.fillStyle=`rgba(214,157,79,${fade*.31})`;
      ctx.fillRect(cx+(i+j*.72)*s*.19,floor+(j-i*.38)*s*.10,1.4,1.4);
    }
    if(land>0){
      ctx.strokeStyle=`rgba(255,202,117,${(1-land)*.55+.12})`;
      ctx.beginPath();ctx.ellipse(cx,floor,s*(2-land*.65),s*(.56-land*.21),0,0,Math.PI*2);ctx.stroke();
    }
    if(kind==='qwen'){
      // Four paths converge on one commitment. Two strands per AI signer.
      for(let seat=0;seat<4;seat++){
        const a=seat*Math.PI/2+.55+t*.22;
        for(const sign of [-1,1])for(let j=0;j<50;j++){
          const u=(j/50+t*.43)%1;
          const phi=a+u*.9+sign*.055*Math.sin(u*24-t*4);
          const radius=(2.8-2.65*u)*s;
          const x=cx+Math.cos(phi)*radius;
          const y=cy+Math.sin(phi)*radius*.61+sign*Math.cos(18*u-t*2)*s*.055;
          ctx.fillStyle=sign>0?'#b4fff1':'#62dfc9';
          ctx.globalAlpha=(.28+.65*Math.pow((Math.sin(24*u-t*7)+1)/2,3))*(1-open*.45);
          ctx.fillRect(x-1.2,y-1.2,2.4,2.4);
        }
      }
    }else if(kind==='gpt2'){
      // Sweep a pulse through the twelve transformer layers.
      for(let i=0;i<12;i++){
        const x=cx+(i-5.5)*s*.44;
        const wave=(t*4.8)%15;
        const hot=Math.exp(-Math.pow(wave-i,2)/2);
        for(let r=-10;r<=10;r++){
          const y=cy+r*s*(.065+.045*hot)+Math.sin(t*4+i*.7)*s*.14;
          ctx.fillStyle=hot>.5?'#fff0ff':'#c5a4ff';
          ctx.globalAlpha=(.22+.74*hot)*(1-open*.4);
          ctx.fillRect(x-1.5,y-1.5,3,3);
        }
      }
    }
    ctx.globalAlpha=1;
    const pts=[];
    lattice.forEach(({x,y,z,r,a,g},i)=>{
      const gate=i/lattice.length*.87, u=smooth(clamp((progress-gate)/.13));
      if(u===0 && r>.21)return;
      const side=x<0?-1:1, gap=open*.66;
      const tx=(x*.83+z*.56+side*gap)*s, ty=(y*.91+(z*.83-x*.56)*.45-Math.abs(x)*open*.15)*s;
      const spin=a+t*(.36+g*.38), radius=s*(1.55+r*2.4);
      const dx=Math.cos(spin)*radius, dy=Math.sin(spin)*radius*.51+(g-.5)*s*2.4;
      const depth=(z*.83-x*.56+1.39)/2.78;
      pts.push([cx+mix(dx,tx,u),cy+mix(dy,ty,u),depth,u,r,g]);
    });
    pts.sort((a,b)=>a[2]-b[2]);
    for(const [x,y,d,u,r,g] of pts){
      const flare=(1-u)*(.35+.65*Math.pow(.5+.5*Math.sin(t*5+g*22),4));
      const size=Math.max(1.1,s*.033)*(0.65+d*.57+flare*.5);
      if(flare>.52 || (u>0 && u<.88 && r<.4)){
        ctx.fillStyle=`rgba(255,163,60,${.19*alpha})`;ctx.fillRect(x-size*1.9,y-size*1.9,size*3.8,size*3.8);
      }
      const edge=Math.min(.98,.23+d*.62+flare*.35);
      ctx.fillStyle=`rgba(255,${Math.round(167+g*61)},${Math.round(81+g*81)},${edge*alpha})`;
      ctx.fillRect(x-size/2,y-size/2,size,size);
    }
  };
}
