import {warm,cool,green,routeLine,glow,star,ghost} from './cosmos.js'
const {sin,cos,PI}=Math
const lock=['escrow','Escrow','Where your GH0ST goes',
 'The Robinhood contract holds your GH0ST. Its deposit receipt records the amount, the paying wallet and all 32 bytes of your ARQ address.',
 'One GH0ST backs one wGH0ST. The contract records a unique deposit number. ARQ uses it to prevent the same deposit from being credited twice.']
const signatures=['quorum','Signatures','Two signatures per validator',
 'At least three of four ARQ validators must agree on the same block. Each vote needs both a lattice-based signature and a hash-based signature.',
 'ARQ uses ML-DSA-87 and SLH-DSA-SHAKE-256s. Their Category 5 signatures bind the block height, transaction, outcome and state root. This protects ARQ consensus. Robinhood and its wallets use their own security rules.']
const proof=['proof','Proof','Find the receipt in the block',
 'The bridge follows a path of hashes from the deposit receipt to the block’s receipts root. Changing even one byte breaks the match.',
 'The proof checks the lockbox address, deposit event, recipient and amount. The headers must link the deposit block to the later block agreed on by both Robinhood providers.']
export const stories=[
 [
 ['wallet','Approval','Give the bridge a spending limit',
  'Your wallet checks the amount and the two addresses. If the bridge needs permission, it asks to spend exactly the GH0ST you entered.',
  'Robinhood gas is paid in ETH. Wallets that support atomic calls can approve and deposit together. Other wallets show separate requests. For a smart account, the deposit event identifies the paying wallet even when another address submits the transaction.'],
 lock,
 ['confirm','Blocks','Count ten more blocks',
  'After the deposit lands, the bridge waits for ten more Robinhood blocks. Two RPC providers must report the same block hash at that height.',
  'The importer checks the chain of headers back to your deposit. This is an early confirmation rule. A later reorganization can still affect the deposit. If the providers disagree, credit waits.'],
 proof,signatures,
 ['credit','Credit','Spend wGH0ST on ARQ',
  'ARQ credits the recipient once the deposit is accepted. The bridge checks the amount and address against the ARQ receipt before showing delivery.',
  'GH0ST uses 18 decimal places on Robinhood. wGH0ST uses nine on ARQ. The bridge accepts up to nine decimal places so it never rounds your deposit. ARQ charges wGH0ST for wrapped transfers and withdrawals.']
 ],
 [
 ['wallet','Wallet','Pin the return address',
  'The connected Robinhood wallet is the destination. GH0ST Wallet shows its full address before signing, even if a smart wallet uses another account to submit transactions.',
  'The ARQ wallet signs the exact beneficiary, amount and escrow. The bridge checks the signed transaction against the request and stops if the selected account changes. The private key stays in the wallet.'],
 ['burn','Burn','Take wGH0ST out of circulation',
  'ARQ removes the amount you’re returning. This burn is permanent. Its receipt records who should receive GH0ST on Robinhood.',
  'The ARQ burn fee is 0.000005981 wGH0ST. New accounts also pay 0.000007998 wGH0ST to register. You need enough wGH0ST for the amount and fees, including the network’s minimum gas balance.'],
 signatures,
 ['proof','Certificate','Check the burn certificate',
  'The GH0ST relayer checks the validator signatures, the burn ID and the exact Robinhood beneficiary before requesting a payout.',
  'The signed burn must match the registered escrow, destination and amount. The relayer checks for an existing payout or a settled burn to avoid a second payment.'],
 ['reserve','Reserve','Pay from the reserve',
  'The operator can advance GH0ST from a funded reserve while the slower reimbursement proof waits. The relayer pays the Robinhood gas.',
  'A fast payout uses operator-controlled liquidity. It depends on available GH0ST, relayer ETH and both networks. The reserve is replenished separately when a matching proof settles. Delays are possible.'],
 ['credit','Receipt','Check the final transfer',
  'The bridge looks up the Robinhood receipt and checks that GH0ST moved from the reserve to the exact wallet you chose.',
  'The bridge checks both the token transfer and the advance event for the same burn ID, amount and recipient. You can reopen the transfer in Activity on this browser to inspect both receipts.']
 ]
]
function text(c,s,x,y,color='#ddd3ef',size=12){
 c.fillStyle=color;c.font=size+'px Mono, monospace';c.textAlign='center';c.fillText(s,x,y)
}
function box(c,x,y,w,h,color,fill='#171329',radius=6){
 c.fillStyle=fill;c.strokeStyle=color;c.lineWidth=1.5
 c.beginPath();c.roundRect(x-w/2,y-h/2,w,h,radius);c.fill();c.stroke()
}
function pulse(c,x,y,color,r=3){
 glow(c,x,y,15,color+'7f');c.fillStyle=color;c.fillRect(x-r,y-r,r*2,r*2)
}
function beam(c,x1,y1,x2,y2,k,color){
 routeLine(c,[[x1,y1],[x2,y2]],color+'70',1.25)
 k=k%1
 pulse(c,x1+k*(x2-x1),y1+k*(y2-y1),color,2)
}
function coin(c,x,y,color){
 glow(c,x,y,28,color+'42')
 box(c,x,y,28,28,color,'#211927',9)
 for(const s of [-1,1]){
  routeLine(c,[[x+7*s,y-8],[x+10*s,y-8],[x+10*s,y+8],[x+7*s,y+8]],color,1.4)
  routeLine(c,[[x+s*4,y-3],[x+s*4,y]],color,2)
 }
 routeLine(c,[[x-2,y+5],[x+2,y+5]],color,1.6)
}
function tick(c,x,y,color){routeLine(c,[[x-6,y],[x-1,y+5],[x+7,y-6]],color,2.6)}
function vault(c,x,y,col,t){
 box(c,x,y,70,52,col)
 for(let i=0;i<3;i++)box(c,x+18,y+10-i*10,16,5,col,col,1)
 box(c,x-12,y,28,28,col,'#251e34',15)
 for(let i=0;i<4;i++){const a=i*PI/2+t;routeLine(c,[[x-12,y],[x-12+cos(a)*10,y+sin(a)*10]],col,2)}
}
export function diagram({c,w,h},type,t,out,enabled){
 const accent=out?cool:warm,to=out?warm:cool
 c.clearRect(0,0,w,h)
 c.save()
 c.translate(w/2,h*.54)
 c.scale(w/440,w/440)
 for(let i=-22;i<23;i++)for(let j=-11;j<=11;j++){
  c.fillStyle='#a383ff22';c.fillRect(i*10,j*10,1.2,1.2)
 }
 const u=t%1,p=(t*.37)%1
 glow(c,-110,0,125,accent+'19');glow(c,110,0,115,to+'1b')
 if(type==='wallet'){
  const a=-126
  ghost(c,a,0,2.95,out?1:0,t)
  beam(c,-87,0,60,0,t*.55,accent)
  box(c,110,0,88,62,to)
  for(let i=0;i<3;i++)routeLine(c,[[83,-16+9*i],[131-i*8,-16+9*i]],to+'aa',3)
  const trail=Array.from({length:Math.round(p*58)},(_,i)=>[84+i,15+5*sin(i*.4)-3*cos(i*.83)])
  if(trail.length)routeLine(c,trail,green,2)
  coin(c,-80+132*p,0,accent)
  text(c,'WALLET',a,60,accent);text(c,'REQUEST',110,60,to)
 }else if(type==='confirm'){
  for(let i=0;i<10;i++){
   const x=-157.5+i*35,on=t*.88%12>=i
   if(i)routeLine(c,[[x-22,0],[x-13,0]],'#a498ca')
   box(c,x,on?-4:0,27,31,on?warm:'#5b536c',on?'#463022':'#15121f')
   text(c,String(i+1),x,on?0:4,on?warm:'#988da8')
  }
  text(c,'RPC A',-101,50,cool);text(c,'RPC B',101,50,cool)
  for(const i of [-1,1])beam(c,i*73,46,i*15,46,t*.6,cool)
  if(t*.88%12>=9)tick(c,0,46,green)
 }else if(type==='proof'){
  const labels=out?['BURN','SIGNATURES','RELAYER']:['RECEIPT','HASH PATH','ROOT']
  for(let i=0;i<4;i++){
   const y=(i-1.5)*23,b=(i<2?-1:1)*28
   const color=out||i===1?accent:'#66587f'
   beam(c,-115,y,-40,b,t*.6,color)
   box(c,-128,y,25,14,color,'#251f34',3)
   if(i===1||out)pulse(c,-128,y,accent,2)
  }
  for(const j of [-1,1]){
   beam(c,-40,j*28,36,0,t*.6+.35,cool)
   box(c,-40,j*28,22,22,cool)
  }
  beam(c,36,0,109,0,t*.6+.7,green)
  box(c,36,0,25,25,green)
  box(c,134,0,45,45,green,'#193033',12);tick(c,134,0,green)
  labels.forEach((s,i)=>text(c,s,(i-1)*130,66,'#dfd2ef'))
 }else if(type==='quorum'){
  for(let i=0;i<4;i++){
   const x=(i-1.5)*86,active=enabled[i]
   const color=active?green:'#736586'
   for(let j=0;j<2;j++){
    const s=active?(j?cool:warm):'#50465e'
    const y=-31+Math.sin(t*2+i*1.5+j)*2
    if(active)beam(c,x+(j?25:-25),y,x,10,t*.56+i*.19,s)
    else routeLine(c,[[x+(j?25:-25),y],[x,10]],s)
    if(j){
     for(let k=-1;k<=1;k++){
      const dx=3*sin(t*2+i)
      routeLine(c,[[x+25+6*k-dx,y-13],[x+25+6*k+dx,y+4]],s)
      routeLine(c,[[x+16,y-4+k*6],[x+34,y-4+k*6]],s)
     }
    }else{
     for(let k=-1;k<=1;k+=2){
      routeLine(c,[[x-25+k*10,y-13],[x-25+k*6,y-6],[x-25,y+2]],s,1.5)
      routeLine(c,[[x-25+k*2,y-13],[x-25+k*6,y-6]],s,1.5)
     }
    }
   }
   box(c,x,14,47,30,color,active?'#133235':'#1d192b',7)
   if(active)tick(c,x,14,color);else text(c,'V'+(i+1),x,18)
  }
  const sufficient=enabled.filter(Boolean).length>=3
  for(let i=0;i<4;i++){
   const x=(i-1.5)*86
   if(enabled[i])beam(c,x,30,x*.45,52,t*.65+i*.12,sufficient?green:warm)
  }
  box(c,0,57,154,23,sufficient?green:warm)
  text(c,sufficient?'QUORUM REACHED':'NEED MORE VOTES',0,61,sufficient?green:warm,12)
 }else if(type==='burn'){
  coin(c,-137,0,cool)
  for(let i=0;i<56;i++){
   const q=(p+i*.033)%1
   c.globalAlpha=1-q; pulse(c,-110+q*150,Math.sin(i*127)*q*46,cool,2)
  }
  c.globalAlpha=1
  box(c,121,0,61,73,green);tick(c,121,-10,green)
  for(let i=0;i<2;i++)routeLine(c,[[102,11+i*9],[140,11+i*9]],green+'aa',2)
  text(c,'wGH0ST',-137,60,cool);text(c,'BURN RECEIPT',121,60,green)
 }else{
  const start=type==='escrow',reserve=type==='reserve'
  if(reserve)vault(c,-128,0,warm,t*.8)
  else if(!start)box(c,-128,0,44,44,green,'#132830',11)
  if(!reserve&&!start)tick(c,-128,0,green)
  if(start)ghost(c,-128,0,3,0,t)
  for(let j=-1;j<=1;j++)beam(c,-84,j*6,86,j*6,t*.44+j*.16+.5,green)
  if(start)vault(c,128,0,warm,t)
  else ghost(c,128,0,3,out?0:1,t)
  coin(c,-85+170*p,0,start?warm:to)
  text(c,reserve?'RESERVE':start?'GH0ST':'VERIFIED',-128,60,start||reserve?warm:green)
  text(c,start?'ESCROW':out?'GH0ST':'wGH0ST',128,60,start?warm:to)
 }
 c.restore()
}
