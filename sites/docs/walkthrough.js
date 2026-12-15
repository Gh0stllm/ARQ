import {createLattice} from '../lattice.js';

const $=id=>document.getElementById(id);
const articles=[...document.querySelectorAll('[data-step]')];
const scenes=[...document.querySelectorAll('[data-scene]')];
const canvas=document.querySelector('.demo-lattice'), draw=createLattice(canvas);
const lights=scenes[1].querySelectorAll('.seat-light');
const families=scenes[2].querySelectorAll('.demo-dots');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const durations=[17000,21000,22000,19000,15000,18000];
const clamp=n=>Math.min(1,Math.max(0,n));
const play=$('demo-play'), next=$('demo-next'), prev=$('demo-prev');
let step=0, elapsed=0, running=false, finished=false, frame=0, last=0;

function reveal(el,p,shift=16){el.style.opacity=p;el.style.transform=`translateY(${(1-p)*shift}px)`;}
function paint(){
  const t=reduced.matches?Infinity:elapsed;
  const p=(delay,length)=>clamp((t-delay)/length);
  if(step===0) draw({progress:p(0,5000),land:p(5000,420),time:Math.min(t,5420)});
  if(step===1){
    reveal(scenes[1].querySelector('.demo-core'),p(0,470),-20);
    lights.forEach((light,i)=>{const order=[0,1,2,3,8,9,10,11].indexOf(i);light.classList.toggle('on',order>=0&&t>=330+order*160);});
  }
  if(step===2)families.forEach((el,i)=>{
    const cover=100-p(i*540,950)*100;
    el.style.opacity=p(i*540,450);
    el.style.maskImage=`linear-gradient(to top,transparent ${cover}%,black ${Math.min(100,cover+7)}%)`;
  });
  if(step===3 || step===5)scenes[step].querySelectorAll('.demo-records span').forEach((el,i)=>reveal(el,p(i*320,560)));
  if(step===4){
    reveal(scenes[4].querySelector('strong'),p(0,540));
    scenes[4].querySelector('i').style.transform=`scaleX(${p(240,1200)})`;
  }
  $('demo-progress').value=elapsed/durations[step];
}
function controls(){
  play.textContent=running?'Pause walkthrough':finished?'Play from start':elapsed?'Resume walkthrough':'Play walkthrough';
  play.disabled=reduced.matches;
  $('demo-replay').textContent=reduced.matches?'Back to first step':'Replay from start';
  prev.disabled=step===0;next.disabled=step===scenes.length-1;
}
function select(index){
  step=index;elapsed=0;finished=false;
  scenes.forEach((el,i)=>el.hidden=i!==step);
  articles.forEach((el,i)=>el.hidden=i!==step);
  $('demo-step').textContent=`Step ${step+1} of ${scenes.length}`;
  controls();paint();
}
function pause(){running=false;cancelAnimationFrame(frame);controls();}
function tick(now){
  if(!running)return;
  elapsed+=Math.max(0,now-last);last=now;
  if(elapsed>=durations[step]){
    if(step===scenes.length-1){elapsed=durations[step];finished=true;paint();pause();return;}
    select(step+1);
  }
  paint();frame=requestAnimationFrame(tick);
}
function start(){
  if(reduced.matches)return;
  if(finished)select(0);
  running=true;last=performance.now();controls();frame=requestAnimationFrame(tick);
}
play.addEventListener('click',()=>running?pause():start());
$('demo-replay').addEventListener('click',()=>{pause();select(0);start();});
function manual(index){pause();select(index);if(!reduced.matches){elapsed=index===0?5420:1800;paint();controls();}}
prev.addEventListener('click',()=>manual(step-1));next.addEventListener('click',()=>manual(step+1));
reduced.addEventListener('change',()=>{if(reduced.matches)pause();controls();paint();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&running)pause();});
$('demo-copy').addEventListener('focusin',()=>{if(running)pause();});
new ResizeObserver(paint).observe(canvas);
$('demo-bottom').hidden=false;select(0);
