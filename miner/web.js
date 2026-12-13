import {make,confirm} from './kit.js'
import {connect,endpoint} from './client.js'
import {random,valid} from './work.js'
const $=id=>document.getElementById(id),text=(id,s)=>$(id).textContent=s
const hosted=location.protocol==='https:'
const pool=location.origin===endpoint,practice=random(),dialog=$('sheet')
if(window.top!==window)throw Error('Open the miner in its own tab.')
let address=practice,worker,job,duty=.35,epoch=0,elapsed=0,startAt=0,attempts=0,hits=0,flashed=-1000,running=false,starting=false,download
let meterAt=0,meterCount=0,stopped=true,revision=0
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
if(pool){text('mode','TRIAL POOL');text('rewardLabel','Simulated wGH0ST');text('hint','Trial shares go to your loopback pool. Switch tabs to pause.')}
function summary(){
 text('attempts',attempts.toLocaleString('en-US'))
 text('shares',hits.toLocaleString())
 let seconds=Math.floor((elapsed+(running?performance.now()-startAt:0))/1000)
 text('timer',[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(v=>String(v).padStart(2,'0')).join(':'))
}
function pause(stop=false,reason){
 epoch++
 if(running)elapsed+=performance.now()-startAt
 running=false;starting=false
 worker?.terminate();worker=null
 if(stop){job=null;stopped=true}
 text('toggle',stopped?'▶  Start mining':'▶  Resume')
 $('toggle').disabled=false;$('stop').hidden=stopped
 text('state',stopped?'STANDBY':'PAUSED')
 text('rate','0');text('unit','H/s')
 text('hint',reason||(stopped?'Stopped. Start a new session whenever you like.':'Mining paused. Your CPU worker has stopped.'))
 summary()
}
function reset(){pause(true);elapsed=attempts=hits=0;text('hash','························');text('earned','0');summary()}
async function start(){
 if(starting||running||document.hidden||dialog.open)return
 if(stopped)reset()
 const run=++epoch
 starting=true;$('toggle').disabled=true
 try{
  const active=job||await connect(address,pool)
  if(epoch!==run||document.hidden)return
  job=active
  const url=URL.createObjectURL(new Blob([WORKER],{type:'text/javascript'}))
  try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
  running=true;starting=stopped=false;startAt=meterAt=performance.now()
  meterCount=attempts;const initial=attempts
  text('toggle','Ⅱ  Pause');text('state','MINING');$('toggle').disabled=false;$('stop').hidden=false
  text('hint','One CPU worker active. Switching tabs pauses mining.')
  worker.onerror=()=>{if(epoch===run)pause(true,'Worker unavailable. Open in a modern browser.')}
  worker.onmessage=async({data})=>{
   if(epoch!==run)return
   attempts=data.n
   const now=performance.now()
   if(now-meterAt>=400){
    const rate=(attempts-meterCount)*1000/(now-meterAt)
    text('rate',rate>1000?(rate/1000).toFixed(1):Math.round(rate))
    text('unit',rate>1000?'kH/s':'H/s')
    text('hash',data.last.slice(0,24))
    summary();meterCount=attempts;meterAt=now
   }
   try{
    for(const proof of data.found){
     if(epoch!==run)return
     await active.submit(proof)
     if(epoch!==run)return
     hits++;flashed=performance.now();summary()
    }
    if(pool&&data.found.length){
     const amount=await active.estimate()
     if(epoch===run)text('earned',amount)
    }
   }catch{if(epoch===run)pause(true,'Trial share rejected or connection lost. Start a new session.')}
  }
  worker.postMessage({seed:active.seed,address,duty,offset:initial})
 }catch{if(epoch===run)pause(true,'Unable to start. Check browser permissions or restart your trial pool.')}
}
$('toggle').onclick=()=>running?pause():start()
$('stop').onclick=()=>pause(true)
document.addEventListener('visibilitychange',()=>{if(document.hidden&&(running||starting))pause(false,'Paused when you left the tab. Resume when ready.')})
window.addEventListener('pagehide',()=>pause(true))
for(const b of $('levels').children)b.onclick=()=>{
 for(const option of $('levels').children)option.setAttribute('aria-pressed',String(option===b))
 duty=Number(b.dataset.duty)
 text('load',Math.round(duty*100)+'% of one core')
 if(running){pause();start()}
}
function node(tag,label,parent=$('body')){
 const n=document.createElement(tag);n.textContent=label;parent.append(n);return n
}
function button(label,fn,primary=false){
 const b=node('button',label);if(primary)b.className='gold'
 b.onclick=async()=>{
  b.disabled=true;text('error','')
  try{await fn()}catch(err){text('error',err.message)}finally{b.disabled=false}
 }
 return b
}
function input(label,type='text'){
 const f=node('input','',node('label',label));f.type=type;f.autocomplete='off';f.spellcheck=false
 if(type==='file')f.accept='.json,application/json'
 else f.maxLength=type==='password'?256:64
 return f
}
function revoke(){if(download)URL.revokeObjectURL(download);download=null}
function open(title){
 if(running||starting)pause()
 revision++;revoke();$('body').replaceChildren();text('title',title);text('error','')
 if(!dialog.open)dialog.showModal()
 dialog.scrollTop=0
}
$('close').onclick=()=>dialog.close()
dialog.onclose=()=>{revision++;revoke();$('body').replaceChildren()}
function pick(a){
 if(!valid(a))throw Error('Use the 64 hexadecimal characters of your native ARQ address.')
 address=a;reset();text('hint','Ready. Choose Start mining to use this device.')
 text('account',a===practice?'Practice session':a.slice(0,10)+'…'+a.slice(-9))
 dialog.close()
}
function create(){
 open('Create a mining wallet')
 node('p','Your device creates an ARQ key. Save the encrypted file and password separately. You need both to recover it. Use a disposable wallet for this trial.')
 const one=input('New password · 14+ characters','password'),two=input('Repeat password','password')
 button('Create encrypted backup',async()=>{
  if(one.value!==two.value)throw Error('Passwords differ.')
  const id=revision,pass=one.value;one.value=two.value=''
  const kit=await make(pass)
  if(revision!==id)return
  open('Check your backup')
  node('p','Download the file, select it below, then re-enter your password. Only the public address is used for mining.')
  node('code',kit.address)
  const link=node('a','Download encrypted wallet ↓')
  download=URL.createObjectURL(new Blob([JSON.stringify(kit)],{type:'application/json'}))
  link.download='ARQ-miner-'+kit.address.slice(0,12)+'.json';link.href=download
  const file=input('Choose the file you saved','file'),pw=input('Backup password','password')
  button('Verify and use address',async()=>{
   const f=file.files[0],id=revision
   if(!f||f.size>9000)throw Error('Select the downloaded wallet file.')
   const secret=pw.value;pw.value=''
   const a=await confirm(await f.text(),secret,kit.address)
   if(id===revision)pick(a)
  },true)
 },true)
}
function wallet(){
 open('Mining destination')
 if(address!==practice){
  node('code',address)
  button('Copy address',async()=>{await navigator.clipboard.writeText(address);text('error','Copied.')})
 }
 node('p',hosted?'Only use a public ARQ address here. Create a wallet at wallet.arq.fyi or in the offline kit. Never paste a private key, seed phrase or password.':'Paste a public ARQ address or make a new encrypted GH0ST Wallet backup. Private keys and seed phrases are never needed to mine.')
 const f=input('Native ARQ address')
 button('Use this address',()=>pick(f.value.trim().toLowerCase()),true)
 if(hosted){
  const a=node('a','Open GH0ST Wallet ↗')
  a.href='https://wallet.arq.fyi/';a.target='_blank';a.rel='noopener noreferrer'
  downloadKit()
 }else button('Create a wallet',create)
 button('Practice without a wallet',()=>pick(practice))
 node('p','Switching addresses resets the session. Restore a mining backup in GH0ST Wallet for Android or Chrome.')
}
$('wallet').onclick=$('change').onclick=wallet
$('guide').onclick=()=>{
 open('How it works')
 node('h3','01   /   Pick a destination')
 node('p','Start in practice mode or use a native ARQ address. Only your current tab remembers the selection.')
 node('h3','02   /   Find shares')
 node('p','A worker searches for a SHA3-256 hash with 13 leading zero bits. A verified share lights up the lattice. This does not produce ARQ blocks. Validators still confirm them.')
 node('h3','03   /   Trial rewards')
 node('p','Payouts are off. The proposed pool combines a separate fund with 20% of eligible wGH0ST fees. All miners together share up to 1,000 wGH0ST per UTC day in proportion to verified work.')
 node('p',pool?'Loopback example only. The model uses 950 funded tokens plus 50 from 250 in fees. Estimates change as others contribute. Restarting the local pool clears trial shares.':'Offline mode counts local work only. For a simulated distribution, run the included trial pool.')
 node('p','CPU work uses power and can heat your device. Choose Quiet or pause anytime. The animation is decorative.')
}
function downloadKit(){
 const a=node('a','Download miner kit ↓')
 a.download='arq-miner.zip';a.href='/arq-miner.zip'
 const digest=node('a','Check SHA-256 ↗')
 digest.href='/sha256.txt';digest.target='_blank';digest.rel='noopener noreferrer'
}
if(hosted){
 text('mode','PUBLIC TRIAL')
 text('terminal','Download for terminal ↓')
 $('get').hidden=false
}
$('terminal').onclick=$('get').onclick=()=>{
 open('Terminal edition')
 if(hosted){
  node('p','macOS · Linux · Windows. Includes the offline browser miner, an encrypted wallet creator and terminal launchers. This trial pays no tokens.')
  downloadKit()
 }
 node('p','Open the extracted ARQ Miner folder in a terminal. With Node.js 22 or newer installed, run')
 node('code','node arq-miner.mjs')
 node('p','Press Enter for practice, A for an address or W for a local encrypted wallet. Confirm with Y to start. Space pauses and Q stops.')
 node('p','To compare miners on this computer, run node trial-pool.mjs and open the local link. In another terminal, run node arq-miner.mjs --pool.')
}
// A toroidal point lattice projected into the canvas. The pulse follows real shares.
const canvas=$('field'),c=canvas.getContext('2d'),tau=Math.PI*2
let lastFrame=-1000,phase=0
let frame
function draw(now){
 if(document.hidden)return
 frame=requestAnimationFrame(draw)
 if(now-lastFrame<(reduced.matches?500:running?38:95))return
 if(!reduced.matches)phase+=Math.min(.1,(now-lastFrame)/1000)*(running?.65:.16)
 lastFrame=now
 const size=Math.round(canvas.clientWidth*Math.min(devicePixelRatio,2))
 if(!size)return
 if(canvas.width!==size)canvas.width=canvas.height=size
 c.setTransform(size/720,0,0,size/720,size/2,size/2)
 c.clearRect(-360,-360,720,720)
 const pulse=reduced.matches?0:Math.max(0,1-(now-flashed)/450)
 const haze=c.createRadialGradient(0,0,88,0,0,339)
 haze.addColorStop(0,'#0b090700');haze.addColorStop(.5,'rgba(217,97,12,'+(.08+pulse*.11)+')');haze.addColorStop(1,'#09080800')
 c.fillStyle=haze;c.fillRect(-350,-350,700,700)
 function arc(r,a,b,color,w=1){
  c.beginPath();c.arc(0,0,r,a,b);c.strokeStyle=color;c.lineWidth=w;c.stroke()
 }
 arc(319,0,tau,'#ffdc9e27');arc(125,0,tau,'#ffad502c')
 for(let k=0;k<120;k++){
  const u=k*tau/120
  arc(k%5===0?317:314,u,u+.002,k%5===0?'#ffc381ab':'#ffcb7b4a',k%5===0?12:5)
 }
 for(let i=0;i<3;i++){
  const p=i*tau/3+phase*.55
  arc(319,p,p+.29,'#ffc177',1.4)
  arc(125,-p,-p+.56,'#ff9637',1.7)
  arc(325,p,p+.003,'#ffdaac',6)
 }
 for(let ring=0;ring<54;ring++){
  const b=ring*tau/54
  for(let i=0;i<178;i++){
   const a=i*tau/178
   const twist=b+3*a+phase*1.4
   const z=Math.sin(twist),r=217+52*Math.cos(twist)+23*Math.sin(3*a-phase)+9*Math.sin(7*a+b+phase)+pulse*5
   const u=a+.19*z+phase*.14
   const x=r*Math.cos(u),y=r*Math.sin(u)*.91+22*z
   const fade=.5+.5*Math.sin(2*a+b+phase*1.3)
   const light=(z+1)*.5
   c.globalAlpha=.19+.52*light+.28*fade
   c.fillStyle=light>.86?'#ffe2ad':fade>.45?'#ffb355':'#d5631b'
   const w=.8+light*1.28+fade*.7+pulse*.32
   c.fillRect(x,y,w,w)
  }
 }
 c.globalAlpha=1
 if(pulse)arc(130+(1-pulse)*178,0,tau,'rgba(255,210,143,'+pulse*.45+')')
}
document.addEventListener('visibilitychange',()=>{cancelAnimationFrame(frame);if(!document.hidden)frame=requestAnimationFrame(draw)})
frame=requestAnimationFrame(draw)
