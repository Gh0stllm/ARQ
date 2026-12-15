import {screen,cosmos} from './cosmos.js'
import {diagram,stories} from './story.js'
const $=id=>document.getElementById(id)
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const enabled=Array(12).fill(true)
const hover={x:-100,y:-100,click:[-9,-9]}
let paused=reduced.matches,opened=false,out=false,route=false,live=null,following=false
let clock=2,last=0,scene,stage,sky={},chapter=0,playing=false,started=0,raf
const pauseIcon='<svg viewBox="0 0 16 16"><path d="M5 3v10m6-10v10" stroke-width="3"/></svg>'
const playIcon='<svg viewBox="0 0 16 16"><path d="M4 2l9 6-9 6Z"/></svg>'
function draw(ms){
 raf=0
 if(!paused)raf=requestAnimationFrame(draw)
 if(!scene||document.hidden)return
 if(ms&&last&&ms-last<1000/30)return
 if(ms&&last)clock+=Math.min(.09,(ms-last)/1000)
 if(ms)last=ms
 cosmos(scene,clock,out,live,hover,sky)
 if(opened&&stage){
  if(playing&&clock-started>=10){
   if(chapter===5){playing=false;setPlayIcon()}
   else select(chapter+1)
  }
  const kind=stories[+route][chapter][0]
  diagram(stage,kind,clock-started+.8,route,enabled)
 }
}
function repaint(){
 cancelAnimationFrame(raf);draw(0)
}
function resize(){
 scene=screen($('wave'));sky={}
 if(opened)stage=screen($('diagram'))
 repaint()
}
function motion(value){
 paused=value;last=0
 document.body.classList.toggle('paused',paused)
 $('motion').innerHTML=(paused?playIcon:pauseIcon)+'<span>'+(paused?'Play':'Pause')+' motion</span>'
 const label=paused?'Play animations':'Pause animations'
 $('motion').title=label;$('motion').setAttribute('aria-label',label)
 if(paused){playing=false;setPlayIcon()}
 repaint()
}
$('motion').onclick=()=>motion(!paused)
reduced.addEventListener('change',()=>motion(reduced.matches))
document.addEventListener('visibilitychange',()=>{last=0;if(!document.hidden)repaint()})
const observer=new ResizeObserver(resize)
observer.observe($('wave'));observer.observe($('diagram'))
const main=document.querySelector('main')
main.addEventListener('pointermove',e=>{
 if(paused||!scene)return
 const b=$('wave').getBoundingClientRect()
 hover.x=e.clientX-b.left;hover.y=e.clientY-b.top
})
main.addEventListener('pointerdown',e=>{
 if(paused||!scene||e.target!==main)return
 hover.click[+(e.clientX>scene.w/2)]=clock
})
export function setRoute(value){
 if(out!==value){
  hover.click[+value]=clock
 }
 out=value;document.body.classList.toggle('returning',out)
 if(paused)repaint()
}
export function setTip(n){
 const label=n?'ARQ #'+n.toLocaleString('en-US'):'ARQ explorer'
 if($('height').textContent!==label&&!paused)$('height').animate([{opacity:.38},{opacity:1}],{duration:430})
 $('height').textContent=label
 $('bars').classList.toggle('on',!!n)
}
function followText(){
 $('follow').hidden=!live
 if(live)$('follow').textContent=(following?'Following transfer · ':'Follow transfer · ')+live.status
}
export function showStep(j,index){
 const map=j.out?[0,2,4,5,5]:[0,1,2,3,5,5]
 const status=j.out?['ARQ signature','Burn confirmation','Escrow payout','Delivery','Delivered']:['Approval','Deposit','Confirmations','Deposit proof','Credit','Delivered']
 const data={step:map[index],out:j.out,status:status[index]+(!j.out&&index===2&&Number.isInteger(j.count)?' '+(j.count||0)+'/10':'')}
 live=data;setRoute(j.out)
 if(opened&&following&&(chapter!==live.step||route!==live.out)){
  route=live.out;select(live.step)
 }
 followText()
}
export function leaveTransfer(direction){
 live=null;following=false;setRoute(direction);followText()
}
function setPlayIcon(){
 $('auto').innerHTML=playing?pauseIcon:playIcon
 $('auto').setAttribute('aria-label',playing?'Pause walkthrough':'Play walkthrough')
 $('chapters').classList.toggle('playing',playing)
}
function updateQuorum(){
 const count=enabled.filter(Boolean).length
 $('quorumStatus').textContent=count+' of 12 votes'
 $('quorumStatus').classList.toggle('short',count<8)
 for(let i=0;i<enabled.length;i++)$('seats').children[i].setAttribute('aria-pressed',String(enabled[i]))
 if(paused)repaint()
}
for(let i=0;i<enabled.length;i++){
 const button=document.createElement('button')
 button.textContent='V'+i
 button.setAttribute('aria-label','Simulated validator '+i)
 button.onclick=()=>{
  playing=false;following=false;setPlayIcon();followText()
  enabled[i]=!enabled[i];updateQuorum()
 }
 $('seats').append(button)
}
function select(n){
 chapter=n;started=clock
 const items=stories[+route]
 const [,,title,body,detail]=items[n]
 $('inward').setAttribute('aria-pressed',String(!route));$('outward').setAttribute('aria-pressed',String(route))
 $('quorum').hidden=items[n][0]!=='quorum'
 if(!$('quorum').hidden){enabled.fill(true);updateQuorum()}
 $('part').textContent='STEP 0'+(n+1)+' / 06'
 $('topic').textContent=title;$('narrative').textContent=body;$('technical').textContent=detail
 $('more').open=false
 $('prev').disabled=n===0
 $('forward').textContent=n===5?'Back to bridge →':'Next →'
 const buttons=items.map((entry,i)=>{
  const b=document.createElement('button')
  b.type='button';b.title=entry[1];b.setAttribute('aria-label','Step '+(i+1)+' · '+entry[1])
  if(i===n)b.setAttribute('aria-current','step')
  if(i<n)b.className='seen'
  b.onclick=()=>{manual(i);$('chapters').children[i].focus({preventScroll:true})}
  return b
 })
 $('chapters').replaceChildren(...buttons)
 setPlayIcon();followText()
 if(!paused)document.querySelector('.words').animate([{opacity:.2,transform:'translateY(7px)'},{opacity:1,transform:'none'}],{duration:330})
 if(paused)repaint()
}
function manual(index){
 playing=false;following=false;select(index)
}
export function openGuide(value,n){
 if(!opened&&!value)return
 opened=value
 $('bridgeView').hidden=opened;$('story').hidden=!opened
 for(const el of [$('storyTab'),$('moveTab')]){
  const current=(el.id==='storyTab')===opened
  el.setAttribute('aria-selected',String(current));el.tabIndex=current?0:-1
 }
 if(opened){
  route=out;following=!!live&&n==null
  playing=!following&&!paused&&n==null
  select(n??live?.step??0)
 }else playing=false
 resize()
}
$('moveTab').onclick=()=>openGuide(false)
$('storyTab').onclick=()=>openGuide(true)
$('proof').onclick=()=>{openGuide(true,out?2:4);$('storyTab').focus({preventScroll:true})}
document.querySelector('.tabs').onkeydown=e=>{
 if(!['ArrowLeft','ArrowRight','End','Home'].includes(e.key))return
 e.preventDefault();openGuide(e.key==='End'||(e.key!=='Home'&&!opened));$(opened?'storyTab':'moveTab').focus()
}
$('storyClose').onclick=()=>{openGuide(false);$('moveTab').focus({preventScroll:true})}
$('prev').onclick=()=>manual(Math.max(0,chapter-1))
$('forward').onclick=()=>chapter===5?$('storyClose').click():manual(chapter+1)
$('inward').onclick=()=>{route=false;manual(0)}
$('outward').onclick=()=>{route=true;manual(0)}
$('auto').onclick=()=>{
 if(paused)motion(false)
 following=false;playing=!playing
 if(playing)select(chapter===5?0:chapter)
 else{setPlayIcon();followText()}
}
$('more').ontoggle=()=>{if($('more').open){following=playing=false;setPlayIcon();followText()}}
$('follow').onclick=()=>{
 if(!live)return
 following=!following;playing=false
 if(following){route=live.out;select(live.step)}
 else followText()
}
motion(paused)
