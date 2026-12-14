import {roster} from './roster.mjs'
const $=id=>document.getElementById(id),view=document.body.dataset.view
const main=view==='validators',phi=view==='phi',panel=$('content')
const motion=matchMedia('(prefers-reduced-motion: reduce)')
const c=$('field'),g=c.getContext('2d'),accent=getComputedStyle(document.body).getPropertyValue('--hue')
const hosts=[true,true,true],TAU=2*Math.PI
let paused=motion.matches,t=0,last=0,frame=0,step=5,advance,visible=true
const note=s=>{$('caption').textContent=s}
function stats(entries){
  $('numbers').replaceChildren(...entries.map(([key,val])=>{
    const box=document.createElement('div'),n=document.createElement('b'),k=document.createElement('small')
    n.textContent=val;k.textContent=key;box.append(n,k);return box
  }))
}
function paint(){
  const w=c.clientWidth,h=c.clientHeight,d=Math.min(2,devicePixelRatio),s=Math.min(w*.45,h*.46)
  if(!w||!h)return
  if(c.width!==Math.round(w*d)||c.height!==Math.round(h*d)){c.width=Math.round(w*d);c.height=Math.round(h*d)}
  g.setTransform(d,0,0,d,d*w/2,d*h*.47);g.clearRect(-w,-h,2*w,2*h)
  const point=(x,y,r,a,lit=true)=>{
    g.globalAlpha=Math.min(1,Math.max(0,a));g.fillStyle=lit?accent:'#fafaff'
    g.fillRect(x*s-r/2,y*s-r/2,r,r)
  }
  for(let i=-23;i<=23;i++)for(let j=-11;j<=11;j++)point(i*.08,j*.08,1,.1,false)
  if(main){
    for(let k=0;k<3;k++){
      const a=TAU*k/3-Math.PI/2+.095*Math.sin(t),x=Math.cos(a)*.75,y=Math.sin(a)*.67
      for(let j=0;j<56;j++){
        const u=j/56,lit=hosts[k]&&Math.cos(10*u+4*t)>.65
        point(x*u,y*u,lit?2.6:1.2,lit?1:.18)
      }
      for(let m=0;m<4;m++){
        const angle=m*TAU/4+t*.45,dx=x+.152*Math.cos(angle),dy=y+.152*Math.sin(angle)
        for(let j=0;j<21;j++){
          const b=j*TAU/21
          point(dx+Math.cos(b)*.074,dy+Math.sin(b)*.074,2.3,hosts[k]?.55+.4*Math.cos(b-2*t):.14,hosts[k])
        }
        point(dx,dy,4,hosts[k]?1:.13)
      }
    }
    for(let i=-5;i<=5;i++)for(let j=-5;j<=5;j++)if(Math.abs(i)+Math.abs(j)<7)point(.023*i,.023*j,2.8,.7+.28*Math.cos(t*5+i+j),hosts.filter(Boolean).length>=2)
  }else{
    for(let i=0;i<120;i++)for(let j=0;j<22;j++){
      const a=i/120*TAU,b=j*TAU/22,phase=t*.5+a
      const r=.63+.22*Math.cos(b+phase*3)
      const x=phi?(i/119-.5)*2.55:r*Math.cos(a+t*.25)*1.32
      const y=phi?.44*Math.sin(a*2+t+b*.12)+.23*Math.cos(b+phase):r*Math.sin(a+t*.25)*.87+.17*Math.sin(b)
      const z=Math.sin(b+phase*3)
      point(x,y,1.25+1.1*(1+z),i<(step+1)*20?.58+.34*z:.10,i%20!==0)
    }
  }
  g.globalAlpha=1
}
function animate(now){
  frame=0
  if(paused||document.hidden||!visible)return
  if(now-last>=32){t+=Math.min(.09,(now-last)*.001);last=now;paint()}
  frame=requestAnimationFrame(animate)
}
function sync(){
  cancelAnimationFrame(frame)
  $('motion').textContent=paused?'▶':'Ⅱ'
  $('motion').setAttribute('aria-label',paused?'Play motion':'Pause motion')
  paint();animate(performance.now())
}
$('motion').onclick=()=>{paused=!paused;if(paused)advance?.(false);sync()}
motion.onchange=()=>{paused=motion.matches;if(paused)advance?.(false);sync()}
document.addEventListener('visibilitychange',()=>{if(document.hidden)advance?.(false);sync()})
new ResizeObserver(paint).observe(c)
new IntersectionObserver(([v])=>{visible=v.isIntersecting;sync()}).observe(c)
function map(){
  panel.innerHTML=`<section class="band"><div class="bar"><div><span class="label">Mainnet · Latest certificate</span><h2 id="height" aria-live="polite">Reading votes…</h2></div><a class="tag" id="proof" hidden>Certificate ↓</a></div>
    <div class="live" id="active"></div><p id="network"></p></section>
    <section class="band"><div class="bar"><div><span class="label">Staging · Outage simulator</span><h2 id="state"></h2></div><button id="reset">Reset hosts</button></div>
    <p>Toggle a host to take its four seats offline. Eight votes can finalize a staging block. Seven must wait.</p>
    <div id="hosts" class="hosts"></div><p class="note">Each group shares one machine. The test stops validator processes and keeps the server running. If one group signs two conflicting blocks, either other group can supply the four votes needed to complete a quorum.</p></section>
    <section class="band"><span class="label">Contabo rehearsal · 14 Dec 2026</span><h2>Four validators offline at a time</h2>
    <p>All twelve histories agreed after 21 blocks and 26 catch-up replays. The 18 ordinary intervals averaged 5.000 seconds. The deliberate seven-vote stop and recovery produced intervals of 12.68 and 7.32 seconds. The repeat also averaged 5.000 seconds over 18 ordinary intervals, ranging from 4.601 to 5.402 seconds. All twelve histories matched again after 31 catch-up replays. Each host recovered its compressed archive from every pair of four fragments.</p>
    <div class="tabs"><a class="tag" href="https://github.com/Gh0stllm/ARQ/tree/staging/validator-failover/ops/failover">Test records ↗</a><a href="https://docs.arq.fyi/#finality">Consensus guide ↗</a></div></section>`
  function update(){
    const votes=hosts.filter(Boolean).length*4
    stats([['Staging seats','12'],['Hosts online',hosts.filter(Boolean).length+' / 3'],['Votes needed',8]])
    $('state').textContent=votes+' available · '+(votes>=8?'Quorum met':'Waiting for votes')
    note('Simulation / '+votes+' of 12 seats')
    for(let i=0;i<3;i++){
      const b=$('group'+i)
      b.setAttribute('aria-pressed',hosts[i])
      b.innerHTML='Host '+String.fromCharCode(65+i)+'  ·  '+(hosts[i]?'Online':'Offline')+
        '<span class="seats">'+Array.from({length:4},(_,j)=>'<span class="seat '+(hosts[i]?'on':'')+'">V'+(i*4+j)+'</span>').join('')+'</span>'
    }
    paint()
  }
  for(let i=0;i<3;i++){
    const b=document.createElement('button');b.id='group'+i;b.className='host'
    b.onclick=()=>{hosts[i]=!hosts[i];update()};$('hosts').append(b)
  }
  $('reset').onclick=()=>{hosts.fill(true);update()};update()
  let prev=0
  async function live(){
    if(document.hidden)return
    try{
      const res=await fetch('/v1/blocks?limit=1',{cache:'no-store',signal:AbortSignal.timeout(4200)})
      if(!res.ok)throw Error()
      const {blocks:[b]}=await res.json(),r=roster(b),age=Date.now()/1000-b.proposed_at_unix
      if(!r||!Number.isFinite(age)||age>40||age< -15||b.height<prev)throw Error()
      if(b.height===prev)return
      prev=b.height
      $('height').textContent='#'+b.height.toLocaleString('en-US')+' · '+r.seats.length+' of '+r.count+' signed'
      $('active').replaceChildren(...Array.from({length:r.count},(_,i)=>{
        const s=document.createElement('span'),ok=r.seats.includes(i)
        s.className=ok?'on':'';s.textContent='V'+i
        const m=document.createElement('small');m.textContent=ok?'Signed':'No vote recorded';s.append(m);return s
      }))
      $('network').textContent='Mainnet uses four seats on one host. Three votes are required. The explorer displays reported signatures. Download the certificate for independent verification.'
      $('proof').href='/v1/blocks/'+b.height+'/finality/certificate.bin';$('proof').hidden=false
    }catch{
      prev=0;$('height').textContent='Live votes unavailable';$('active').replaceChildren();$('proof').hidden=true
      $('network').textContent='Waiting for a fresh block with the expected validator roster.'
    }
  }
  live();setInterval(live,5000);document.addEventListener('visibilitychange',live)
}
async function replay(){
  const response=await fetch('/network/'+view+'.json')
  if(!response.ok)throw Error()
  const r=await response.json()
  if(r.runs.length!==3||r.blocks.length!==18||!r.blocks.every((b,j)=>b.height===127+j&&b.tokens.length===20&&b.votes===4))throw Error()
  stats([['Model image','2.49 GB'],['Tokens / block',20],['Inside 5 s',r.below_5s+' / 18']])
  panel.innerHTML=`<section class="band"><div class="bar"><div><span class="label">Recorded staging run</span><h2>Six blocks, one answer</h2></div>
    <button id="play">Replay 30 s</button></div><div class="tabs" id="prompts"></div>
    <div id="question"></div><div class="steps" id="steps"></div><div class="bar"><span class="micro" id="summary"></span><span class="micro" id="timer"></span></div>
    <p id="result" aria-live="polite"></p><div class="note" id="caution"></div>
    <details><summary>Inspect token IDs and state root</summary><p id="ids"></p><dl id="fields"></dl></details></section>
    <section class="band"><span class="label">Four validators · Category 5</span><h2>From signed history</h2>
    <p>ARQ stores ${phi?"Phi’s":"Gemma’s"} Q4_K_M weights on this staging chain. Regular chat runs a restored copy on ARQ’s off-chain execution layer. Four staging validators reconstructed the model, generated the same token IDs and replayed the ledger after a restart. Each block also carried three payments. The animation follows five-second slots. The recorded work time varies by block.</p>
    <p class="note">These are fixed 120-token samples. The last sentence can end mid-thought. Choose regular chat for an off-chain reply or publish a new question on the staging chain.</p>
    <div class="tabs"><a class="tag" href="https://${view}.arq.fyi/">Chat with ${phi?"Phi":"Gemma"} ↗</a><a href="https://${view}.arq.fyi/onchain.html">Ask on staging ↗</a><a href="https://github.com/Gh0stllm/ARQ/tree/staging/validator-failover/ops/qwen/dual">Measurements ↗</a></div></section>`
  let run=0,interval=0
  function show(i){
    step=i;const b=r.blocks[run*6+i],item=r.runs[run]
    $('question').textContent=item.question
    for(const [j,s] of [...$('steps').children].entries()){
      const row=r.blocks[run*6+j];s.innerHTML='#'+row.height+'<small>'+row.seconds.toFixed(3)+' s</small>'
      s.setAttribute('aria-pressed',j===i);s.classList.toggle('done',j<=i)
    }
    for(const [j,button] of [...$('prompts').children].entries())button.setAttribute('aria-pressed',run===j)
    $('summary').textContent='Block '+b.height+' · 4 votes · 3 transfers'
    $('timer').textContent=b.seconds.toFixed(3)+' seconds of work'
    note('Staging / '+((i+1)*20)+' of 120 tokens')
    $('result').textContent=i===5?item.response:'Select the sixth block to read the complete sample.'
    $('caution').textContent=phi&&run===0&&i===5?'Correction · Ordinary lunar phases come from our changing view of the illuminated half of the Moon. Earth blocking sunlight causes a lunar eclipse.':''
    $('ids').textContent=b.tokens.join('  ·  ')
    $('fields').replaceChildren()
    for(const [key,value] of Object.entries({'Block root':b.root,'Request ID':item.request,'Model SHA-256':r.sha256,'Staging chain':r.chain})){
      const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=key;dd.textContent=value;$('fields').append(dt,dd)
    }
    paint()
  }
  advance=play=>{
    clearInterval(interval);interval=0;$('play').textContent=play?'Pause replay':'Replay 30 s'
    if(play){
      let n=0;show(0)
      interval=setInterval(()=>{if(++n===6)advance(false);else show(n)},5000)
    }
  }
  $('play').onclick=()=>advance(!interval)
  for(const title of ['Moon phases','Quorum','Short story']){
    const b=document.createElement('button'),j=$('prompts').children.length;b.textContent=title
    b.onclick=()=>{advance(false);run=j;show(5)};$('prompts').append(b)
  }
  for(let i=0;i<6;i++){
    const b=document.createElement('button');b.onclick=()=>{advance(false);show(i)};$('steps').append(b)
  }
  show(5)
}
sync()
Promise.resolve(main?map():replay()).catch(()=>{panel.textContent='Could not load this recorded run. Refresh to retry.'}).finally(()=>panel.removeAttribute('aria-busy'))
