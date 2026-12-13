// Original pixel ghost. All positions follow a logical half-resolution canvas.
export function animate(canvas, pet, small=false) {
  const c=canvas.getContext('2d'), reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const shape=[
    '       ######       ',
    '     ##########     ',
    '   ##############   ',
    '  ################  ',
    '  ################  ',
    ' ################## ',
    ' ################## ',
    '####################',
    '####################',
    '####################',
    '####################',
    '####################',
    '####################',
    '####################',
    '####################',
    '####################',
    '####################',
    '####### #### #######',
    '######   ##   ######',
    '####            ####'
  ];
  const dots=Array.from({length:58},(_,i)=>[Math.sin(i*61.55)*170,Math.cos(i*7.722)*62,1+i%3]);
  let targetX=0,targetY=0,x=0,y=0,bounce=-1000,prev=0,id;
  const pointer=e=>{
    const r=canvas.getBoundingClientRect();
    targetX=Math.tanh((e.clientX-r.left-r.width/2)/180);
    targetY=Math.tanh((e.clientY-r.top-r.height/2)/120);
  };
  const play=()=>{bounce=performance.now();};
  if(!small){window.addEventListener('pointermove',pointer,{passive:true});pet.addEventListener('click',play)}
  function draw(now){
    id=requestAnimationFrame(draw);
    if(!canvas.isConnected){cancelAnimationFrame(id);return}
    if(!canvas.offsetWidth||document.hidden||now-prev<33)return;
    if(small){const r=canvas.getBoundingClientRect();if(r.bottom<0||r.top>innerHeight)return}
    prev=now;
    const t=reduced.matches?0:now/1000, jump=reduced.matches?0:Math.max(0,1-(now-bounce)/850);
    x+=((reduced.matches?0:targetX)-x)*.14;y+=((reduced.matches?0:targetY)-y)*.14;
    c.setTransform(2,0,0,2,0,0);c.clearRect(0,0,410,170);c.translate(205,80);
    function rect(color,x,y,w,h){c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),w,h)}
    if(!small){
      for(let i=0;i<dots.length;i++){
        const [a,b,r]=dots[i];
        if(Math.abs(a)<72)continue;
        c.globalAlpha=.24+.18*Math.cos(i+t*2);
        rect('#ffb758',a,b+6*Math.sin(i+t*.85),r/2,r/2);
      }
      for(const [j,[a,b,s]] of [[-91,-24,3],[83,17,3],[-64,26,2],[59,-48,2],[114,-12,1.4],[-121,10,1]].entries()){
        const phase=Math.cos(2*t+j*2),k=s*(1+.18*phase+jump*.45);
        c.globalAlpha=.78+.2*phase;
        for(let i=-2;i<=2;i++){const n=[1,2,5,2,1][2+i];rect(j%2?'#ffb142':'#ffd689',a-n*k/2,b+6*Math.sin(t+j)+i*k,n*k,k+.2)}
      }
      c.globalAlpha=.18;
      for(let i=-2;i<=2;i++)rect('#d28427',-25+Math.abs(i)*6,73+2*i,50-Math.abs(i)*12,1);
    }
    const thinking=canvas.classList.contains('thinking');
    if(thinking){
      for(const dir of [-1,1]){
        for(let n=0;n<12;n++){
          const f=(t*.55+n/12)%1;
          const a=dir*(195-f*140), b=18*Math.sin(f*8+t*4+dir);
          const r=3+f*5;
          c.globalAlpha=.17+.8*f;
          rect(f>.72?'#ffdd94':'#fd9d25',a-r/2,b,r,r);
        }
      }
    }
    c.globalAlpha=1;
    c.save();c.translate(x*4,2+Math.sin(t*(thinking?4:2.25))*5-13*Math.sin(jump*Math.PI));
    c.rotate(.025*Math.sin(t*1.6)+jump*.36*Math.sin(4*Math.PI*jump));
    const k=small?7:5;
    c.scale(k,k);c.translate(-10,-10);
    for(let row=0;row<20;row++){
      for(let col=0;col<20;col++){
        if(shape[row][col]!=='#')continue;
        const off=row>15?Math.round(Math.sin(t*4+col*.62)*1.06):0;
        const level=(row*.85+Math.abs(col-7)*.65)+((row+col)%2===0?-.85:.85);
        let color=level<5?'#ffe4a2':level<10?'#ffcc67':level<16?'#ffb338':level<20?'#ff9223':'#e76b18';
        if(col>16||row>=18)color=level<15?'#ffa528':'#ee7219';
        if((col===4&&row===4)||(col===3&&row===5)||(col===5&&row===4))color='#fff2c6';
        rect(color,col,row+off,1.06,row===15?2.06:1.06);
      }
    }
    const blink=(t%4.05>3.87)||(jump>.33&&jump<.78);
    for(const a of [5,12]){
      const left=a+Math.round(thinking?Math.sin(t*3)*1.6:x*1.5),top=6+Math.round(y);
      rect('#28180e',left,blink?top+3:top,3,blink?1:5);
      if(!blink)rect('#fff9de',left+1,top+1,1,1);
    }
    rect('#de6221',3,11,2,1);rect('#de6221',15,11,2,1);
    if(thinking){rect('#622812',9,12,2,1+Math.round(1+Math.sin(t*7)))}else if(jump>0){rect('#482308',9,12,2,1);rect('#482308',8,11,1,1);rect('#482308',11,11,1,1)}
    c.restore();
  }
  id=requestAnimationFrame(draw);
  return ()=>{cancelAnimationFrame(id);window.removeEventListener('pointermove',pointer);pet?.removeEventListener('click',play)};
}
