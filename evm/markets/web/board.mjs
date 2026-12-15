import {getAddress,toQuantity} from 'ethers'
import {market,factory} from '../compile.mjs'
import {lumaAddress,factoryAddress} from '../release.mjs'
import {fundedAddress,legacyHistory,fundedHistory} from '../luma-config.mjs'
import {supply,unit,format} from './math.mjs'
import {cap,curve,trade} from './curve.mjs'

const el=(tag,cls='',text='')=>{
 const n=document.createElement(tag)
 n.className=cls
 n.textContent=text
 return n
}
const num=n=>n.toLocaleString('en-US')
const price=n=>n.toFixed(8).replace(/0+$/,'').replace(/\.$/,'')
const tokens=n=>num(n/unit)+format(n%unit).slice(1)
const svg=(tag,props,parent)=>{
 const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
 for(const [k,v] of Object.entries(props))node.setAttribute(k,v)
 parent.append(node)
 return node
}
function chart(host,uid,state,trades,height,history){
 host.replaceChildren()
 const caption=el('div','chart-label')
 const value=el('strong'),label=el('span')
 caption.append(value,label)
 host.append(caption)
 if(history&&!trades.length){
  value.textContent='No trades in the last 128 blocks'
  label.textContent='Execution prices appear after a swap.'
  host.append(el('div','empty-plot','No fills'))
  return
 }
 const at=i=>state.start+(state.end-state.start)*BigInt(i)/100n
 const position=Number(state.reserve-state.start)/Number(state.end-state.start)*100
 const samples=history?trades.map(t=>t.price):Array.from({length:101},(_,i)=>state.priceAt(at(i)))
 const high=Math.max(...samples),low=Math.min(...samples)
 const spread=high-low||Math.max(high*.01,1e-12)
 const y=v=>80-68*((v-low+(high===low?spread/2:0))/spread)
 const xs=history?trades.map(t=>(t.height-height+127)/127*100):samples.map((_,i)=>i)
 const plot=el('div','plot')
 const graph=svg('svg',{viewBox:'0 0 100 92',preserveAspectRatio:'none','aria-hidden':'true'},plot)
 const defs=svg('defs',{},graph),gradient=svg('linearGradient',{id:uid,x1:0,y1:0,x2:0,y2:1},defs)
 for(const [offset,opacity] of [[0,.34],[1,.015]])svg('stop',{offset,'stop-color':'currentColor','stop-opacity':opacity},gradient)
 const d=samples.map((v,i)=>(i?'L':'M')+xs[i]+' '+y(v)).join(' ')
 if(!history&&high!==low){
  plot.append(el('span','y-high',price(high)),el('span','y-low',price(low)))
 }
 if(samples.length>1){
  svg('path',{d:d+'V92H'+xs[0]+'Z',fill:'url(#'+uid+')'},graph)
  svg('path',{d,fill:'none',stroke:'currentColor','stroke-width':2.5,'vector-effect':'non-scaling-stroke',class:'trace'},graph)
 }
 const marker=(x,v,cls)=>{
  const dot=el('i',cls)
  dot.style.left=x+'%';dot.style.top=y(v)/92*100+'%'
  plot.append(dot)
  return dot
 }
 if(history)trades.forEach((t,i)=>marker(xs[i],t.price,'fill-dot '+(t.buy?'buy':'sell')))
 else marker(position,state.spot,'now-dot')
 const cursor=marker(0,low,'inspect-dot')
 const range=el('input','scan')
 range.type='range';range.min=0;range.max=samples.length-1;range.step=1
 range.setAttribute('aria-label',history?'Inspect trades by block':'Explore reserve amounts in wGH0ST')
 const axis=el('div','bar axis')
 const first=history?'#'+num(height-127):format(state.start),last=history?'#'+num(height):format(state.end)
 axis.append(el('span','',first),el('span','',history?'ARQ block':'Reserve · wGH0ST'),el('span','',last))
 function read(i){
  const active=i!=null
  i=i??(history?trades.length-1:Math.round(position))
  range.value=i
  cursor.hidden=!active
  if(active){
   cursor.style.left=xs[i]+'%';cursor.style.top=y(samples[i])/92*100+'%'
  }
  const t=trades[i]
  const r=active?at(i):state.reserve
  value.textContent=price(history||active?samples[i]:state.spot)+' wGH0ST / 1M'
  label.textContent=history?(t.buy?'Buy':'Sell')+' · '+format(t.paid)+' wGH0ST · #'+num(t.height):
   (active?'Curve at '+format(r)+' wGH0ST':'Current price · before fees')
  range.setAttribute('aria-valuetext',label.textContent+' · '+value.textContent)
 }
 range.oninput=()=>read(Number(range.value))
 range.onpointermove=e=>{
  const rect=range.getBoundingClientRect(),x=(e.clientX-rect.left)/rect.width*100
  read(xs.reduce((best,v,i)=>Math.abs(x-v)<Math.abs(x-xs[best])?i:best,0))
 }
 range.onpointerleave=range.onblur=()=>read()
 plot.append(range);host.append(plot,axis);read()
}
function card(p,logo){
 const item=el('article','launch-card'),left=el('div','identity'),right=el('div','graph')
 if(p.market===lumaAddress||p.seeded)item.classList.add('luma')
 const heading=el('div','entry')
 const badge=el('span','monogram',p.ticker.slice(0,2))
 const title=el('h3','',p.seeded?'Luma V2':p.name),symbol=el('span','pair-symbol',p.ticker+' / wGH0ST')
 title.append(symbol)
 const link=el('a','trade-link','Trade ↗')
 link.href='https://dex.arq.fyi/#'+p.market
 if(p.market===lumaAddress){link.href=legacyHistory;link.textContent='History ↗';title.prepend('Legacy · ')}
 heading.append((p.market===lumaAddress||p.seeded)?logo():badge,title,link)
 const contract=el('code','asset-id',p.market)
 const meter=el('progress'),stats=el('dl'),status=el('span'),progress=el('strong')
 meter.max=Number(p.seeded?supply:cap);meter.setAttribute('aria-label',p.ticker+(p.seeded?' in circulation':' reserve cap used'))
 const bar=el('div','bar capacity')
 bar.append(status,progress)
 const row=label=>{
  const r=el('div'),v=el('dd')
  r.append(el('dt','',label),v);stats.append(r);return v
 }
 const reserve=row('Real reserve'),outside=row('Outside pool'),inventory=row('Pool inventory')
 left.append(heading,contract,bar,meter,stats)
 if(p.market===lumaAddress||p.seeded){
  const a=el('a','asset-download','Download LUMA logo ↓')
  a.href='/assets/luma.png';a.download='LUMA.png';left.append(a)
 }
 if(p.seeded){
  const a=el('a','asset-download','Legacy LUMA · Launch history ↗')
  a.href=legacyHistory
  const receipt=el('a','asset-download','10,000 wGH0ST seed · Receipt ↗')
  receipt.href=fundedHistory
  left.append(receipt,a,el('code','asset-id',lumaAddress))
 }
 const toggles=el('div','switches'),line=el('button','','Bonding curve'),recent=el('button','','Trades')
 const host=el('div','view')
 toggles.append(line,recent);right.append(toggles,host);item.append(left,right)
 let history=false,last
 const draw=()=>{
  line.setAttribute('aria-pressed',String(!history));recent.setAttribute('aria-pressed',String(history))
  chart(host,'curve-'+p.market,last.state,last.trades,last.height,history)
 }
 line.onclick=()=>{if(history){history=false;draw()}}
 recent.onclick=()=>{if(!history){history=true;draw()}}
 return {item,update(state,trades,height){
  const changed=!last||state.reserve!==last.state.reserve||state.inventory!==last.state.inventory
  last={state,trades,height}
  recent.textContent='Trades · '+trades.length
  if(changed){
   status.textContent=state.state;progress.textContent=state.percent+(state.seeded?'% circulating':'% of cap')
   meter.value=Number(state.seeded?state.circulating:state.reserve)
   meter.setAttribute('aria-valuetext',progress.textContent)
   reserve.textContent=format(state.reserve)+(state.seeded?' wGH0ST':' / 10 wGH0ST')
   outside.textContent=tokens(state.circulating)
   inventory.textContent=tokens(state.inventory)
  }
  if(changed||(history&&!host.contains(document.activeElement)))draw()
  else if(history)host.querySelector('.scan')?.addEventListener('blur',draw,{once:true})
 }}
}

// The public RPC supports 16 batch calls and 128 blocks per log query.
// Reject snapshots that overlap a change to a tracked contract.
async function snapshot(post,pairs){
 if(!pairs.length)return []
 const queries=pairs.flatMap(({market:to})=>['reserve','balanceOf'].map(name=>({
  name,to,data:market.abi.encodeFunctionData(name,name==='reserve'?[]:[to])
 })))
 const responses=await post(queries.map(({to,data},id)=>({
  id,method:'eth_call',params:[{to,data},'latest'],jsonrpc:'2.0'
 })))
 const values=queries.map(({name},i)=>market.abi.decodeFunctionResult(name,responses.find(r=>r.id===i).result)[0])
 return pairs.map((_,i)=>curve(values[2*i],values[2*i+1],pairs[i].seeded))
}
const topic=market.abi.getEvent('Trade').topicHash
export function launchBoard({rpc,post,registry,logo,onCount}){
 const cards=document.getElementById('cards'),feed=document.getElementById('feed'),sync=document.getElementById('sync')
 let last=0,all=[],events=[],states=[],timer,checked=0
 const views=new Map()
 async function refresh(force=false){
  if(sync.disabled)return
  clearTimeout(timer)
  sync.disabled=true
  try{
   const [chain,block,encoded]=await Promise.all([rpc('eth_chainId'),rpc('eth_blockNumber'),
    rpc('eth_call',[{to:factoryAddress,data:factory.abi.encodeFunctionData('count')},'latest'])])
   const height=Number(block),count=Number(factory.abi.decodeFunctionResult('count',encoded)[0])
   if(chain!=='0x41525101'||!Number.isSafeInteger(height)||height<last)throw Error()
   const reset=force||count!==all.length||!last||height-last>=128
   const next=await registry(count,all)
   const start=reset?height-127:last+1
   const logs=start<=height&&count?await rpc('eth_getLogs',[{address:next.map(p=>p.market),topics:[topic],
    fromBlock:toQuantity(start),toBlock:block}]):[]
   const fresh=logs.map(log=>{
    const address=getAddress(log.address),h=Number(log.blockNumber)
    if(log.removed||!next.some(p=>p.market===address)||h<start||h>height)throw Error()
    const args=market.abi.decodeEventLog('Trade',log.data,log.topics)
    return {...trade(args,h,address===fundedAddress),address}
   })
   const trades=(reset?[]:events.filter(t=>t.height>height-128)).concat(fresh).sort((a,b)=>a.height-b.height)
   const reload=reset||fresh.length||height-checked>=60
   let pools=states
   if(reload){
    pools=await snapshot(post,next)
    // An overlapping block can change either inventory or reserve mid-read.
    // A trade in that window must be included before displaying the new state.
    const end=Number(await rpc('eth_blockNumber'))
    if(end!==height){
     if(end<height||end-height>127)throw Error()
     const updates=await rpc('eth_getLogs',[{address:[factoryAddress,...next.map(p=>p.market)],fromBlock:toQuantity(height+1),toBlock:toQuantity(end)}])
     if(updates.length)throw Error()
    }
    checked=height
   }
   if(count&&!all.length)cards.replaceChildren()
   if(!count)cards.textContent='Waiting for the first launch.'
   next.forEach((p,i)=>{
    if(!views.has(p.market)){
     const view=card(p,logo)
     views.set(p.market,view)
     view.item.id=p.market;cards.prepend(view.item)
     if(location.hash==='#'+p.market)view.item.scrollIntoView({block:'center'})
    }
    views.get(p.market).update(pools[i],trades.filter(t=>t.address===p.market),height)
   })
   if(!last||count!==all.length)onCount(count)
   all=next;last=height;states=pools;events=trades
   feed.textContent=count+' / 8 launched · Block '+num(last)
   feed.classList.remove('stale')
   document.getElementById('block').textContent='ARQ mainnet · #'+num(last)+' ↗'
  }catch{
   feed.classList.add('stale')
   feed.textContent=last?'Update delayed · Last read #'+num(last):'Could not load markets. Retrying…'
  }finally{
   sync.disabled=false
   if(!document.hidden)timer=setTimeout(()=>refresh(),feed.classList.contains('stale')?5000:15000)
  }
 }
 sync.onclick=()=>refresh(true)
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(timer);else refresh(true)})
 refresh()
}
