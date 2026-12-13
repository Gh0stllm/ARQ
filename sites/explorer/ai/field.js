// Parametric trefoil with 12 travelling bands, one impulse per streamed token.
export function field(canvas,toggle) {
  const ctx=canvas.getContext('2d'), tau=Math.PI*2;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  let paused=motion.matches,visible=false,frame,then=0,t=0,birth=-10,angle=0,tilt=0;
  const path=[];
  for(let j=0;j<216;j++){
    const u=j*tau/216, a=2*u, r=.65+.254*Math.cos(3*u);
    const x=r*Math.cos(a),y=r*Math.sin(a),z=.44*Math.sin(3*u);
    const tangent=[-2*y-.762*Math.sin(3*u)*Math.cos(a),2*x-.762*Math.sin(3*u)*Math.sin(a),1.32*Math.cos(3*u)];
    const len=Math.hypot(...tangent),l=Math.hypot(...tangent.slice(0,2));
    const [dx,dy,dz]=tangent.map(n=>n/len);
    const nx=tangent[1]/l,ny=-tangent[0]/l;
    path.push({x,y,z,nx,ny,bx:-ny*dz,by:nx*dz,bz:ny*dx-nx*dy});
  }
  function render(now) {
    frame=null;
    if(!visible||document.hidden)return;
    if(!paused)frame=requestAnimationFrame(render);
    if(!paused && now-then<31)return;
    if(!paused)t+=Math.min(.05,(now-then)/1000);
    then=now;
    const w=canvas.clientWidth,h=canvas.clientHeight,d=Math.min(2,devicePixelRatio);
    if(w===0||h===0)return;
    if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){
      canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
    }
    const radius=Math.min(w*.43,h*.422);
    ctx.setTransform(d,0,0,d,w*d/2,h*d/2);ctx.clearRect(-w/2,-h/2,w,h);
    const a=t*.2+angle-.4,b=.45+.33*Math.sin(t*.41)+tilt;
    const ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);
    const age=t-birth;
    ctx.strokeStyle='#f8bc6330';ctx.lineWidth=.75;
    for(let j=0;j<96;j++){
      const u=tau*j/96,r=radius*1.09;
      ctx.beginPath();ctx.moveTo(r*Math.cos(u),r*Math.sin(u));
      ctx.lineTo((r+(j%8?2:8))*Math.cos(u),(r+(j%8?2:8))*Math.sin(u));ctx.stroke();
    }
    if(age<1){
      ctx.globalAlpha=1-age;ctx.strokeStyle='#ffcb87';ctx.beginPath();
      ctx.arc(0,0,radius*(.42+age*.88),0,tau);ctx.stroke();
    }
    const scale=Math.min(1,radius/155),groups=Array.from({length:16},()=>[]);
    path.forEach(({x,y,z,nx,ny,bx,by,bz},i)=>{
      const wave=(i/216-t*.115+100)%1;
      const bright=Math.pow(Math.cos(wave*tau*1.5),24);
      const impulse=age<.78?Math.exp(-Math.pow((i/216-age*1.4)*10,2)):0;
      const width=.148+.017*Math.sin(t*2+i*.18)+impulse*.05;
      for(let k=0;k<36;k++){
        const u=k*tau/36+i*tau/216+t*.39,c=width*Math.cos(u),s=width*Math.sin(u);
        const X=x+c*nx+s*bx,Y=y+c*ny+s*by,Z=z+s*bz;
        const depth=(Y*sb+Z*cb),y1=Y*cb-Z*sb;
        const value=Math.max(0,Math.min(15,Math.floor(6+depth*6+bright*6+impulse*9+2*Math.sin(u))));
        const r=radius*(1+.17*depth);
        groups[value].push((X*ca-y1*sa)*r,(X*sa+y1*ca)*r);
      }
    });
    groups.forEach((g,k)=>{
      ctx.fillStyle=k>12?'#fff3d6':k>7?'#ffc575':'#e7963c';ctx.globalAlpha=.16+k*.055;
      const size=(1.02+k*.111)*scale;
      for(let i=0;i<g.length;i+=2)ctx.fillRect(g[i],g[i+1],size,size);
    });
    ctx.globalAlpha=1;
  }
  function wake(){cancelAnimationFrame(frame);then=0;frame=requestAnimationFrame(render)}
  function state(){toggle.textContent=paused?'▶':'Ⅱ';toggle.setAttribute('aria-label',paused?'Play animation':'Pause animation');wake()}
  toggle.onclick=()=>{paused=!paused;state()};
  motion.onchange=()=>{paused=motion.matches;state()};
  canvas.onpointermove=e=>{if(e.buttons===1&&!paused){angle+=e.movementX*.01;tilt+=e.movementY*.01}};
  new ResizeObserver(wake).observe(canvas);
  new IntersectionObserver(([e])=>{visible=e.isIntersecting;wake()}).observe(canvas);
  document.addEventListener('visibilitychange',wake);state();
  return ()=>{birth=t};
}
