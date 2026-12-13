import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createInterface} from 'node:readline/promises'
import {stdin,stdout} from 'node:process'
import {make,confirm} from './kit.js'
import {valid,engine,search,random} from './work.js'
import {connect} from './client.js'
const args=process.argv.slice(2)
const ansi=stdout.isTTY&&!process.env.NO_COLOR
const gold=s=>ansi?'\x1b[38;5;215m'+s+'\x1b[0m':s
const delay=t=>new Promise(done=>setTimeout(done,t))
function secret(label){
 return new Promise((resolve,reject)=>{
  stdout.write(label)
  stdin.setRawMode(true);stdin.resume()
  let value=''
  function finish(error){
   stdin.off('data',input);stdin.setRawMode(false);stdin.pause()
   stdout.write('\n')
   if(error)reject(Error(error));else resolve(value)
  }
  function input(bytes){
   for(const c of bytes.toString()){
    if(c==='\r'||c==='\n')return finish()
    if(c==='\x03'||c==='\x04')return finish('Cancelled')
    if(c==='\x7f'||c==='\b')value=value.slice(0,-1)
    else if(c>=' '&&value.length<257)value+=c
   }
  }
  stdin.on('data',input)
 })
}
async function ask(prompt){
 const rl=createInterface({input:stdin,output:stdout})
 try{return (await rl.question(prompt)).trim()}finally{rl.close()}
}
async function setup(){
 const dir=path.join(os.homedir(),'.arq-miner'),file=path.join(dir,'wallet.json')
 const exists=fs.existsSync(file)
 const answer=(await ask('[Enter] Practice   [a] ARQ address   '+(exists?'[w] My wallet':'[w] Create wallet')+'   [q] Exit  ')).toLowerCase()
 if(answer==='q')return
 if(!answer)return {address:random(),practice:true}
 if(answer==='a')return {address:(await ask('Public ARQ address (64 hex characters)  ')).toLowerCase()}
 if(answer!=='w')throw Error('Choose a listed option.')
 if(exists){
  const data=JSON.parse(fs.readFileSync(file,'utf8'))
  if(data.format!=='GH0ST-ARQ-1'||!valid(data.address))throw Error('Invalid local wallet.')
  console.log('Using public address from '+file)
  return {address:data.address}
 }
 console.log('New ML-DSA wallet. Use a unique password (14+ characters). Input is hidden.')
 let pass=await secret('Password  ')
 if(pass!==await secret('Repeat password  '))throw Error('Passwords differ.')
 const data=await make(pass)
 fs.mkdirSync(dir,{recursive:true,mode:0o700})
 fs.writeFileSync(file,JSON.stringify(data),{flag:'wx',mode:0o600})
 await confirm(fs.readFileSync(file,'utf8'),pass,data.address)
 pass=''
 console.log('Encrypted wallet verified. Back up '+file+' on another device. Save the password separately. Restore with GH0ST Wallet for Chrome or Android.')
 return {address:data.address}
}
function lattice(t,width){
 const rows=10,cols=Math.min(66,width-2),pixels=Array.from({length:rows},()=>Array(cols).fill(' '))
 for(let i=0;i<420;i++){
  const a=i*.045,b=a*3+t
  const x=Math.round((cols-1)*(.5+.46*Math.sin(a)*Math.cos(.45*t)+.25*Math.cos(b)*Math.sin(.45*t)))
  const y=Math.round(4.5+3.3*Math.cos(a)+1.1*Math.sin(b))
  if(x>=0&&x<cols&&y>=0&&y<rows)pixels[y][x]='.:+*#@'[Math.floor(2.9+2.89*Math.sin(b+t))]
 }
 return pixels.map(x=>x.join('')).join('\n')
}
async function main(){
 console.log(gold(' ARQ  /  GH0ST     MINER  01')+'\nLocal proof-of-work trial. No wGH0ST payouts. One CPU worker, 35% target.\n')
 if(args.includes('--help'))return console.log('node arq-miner.mjs   [--pool]   [--test]\n--pool joins the local trial at 127.0.0.1:7331. --test runs a 3-second local test with a random trial ID.')
 const test=args.includes('--test')
 if(!test&&!stdin.isTTY)throw Error('Open this app in a terminal to start.')
 const profile=test?{address:random(),practice:true}:await setup()
 if(!profile)return
 const {address,practice}=profile
 if(!valid(address))throw Error('Invalid ARQ address.')
 const pool=args.includes('--pool')
 if(!test){
  console.log((practice?'Temporary practice ID':'Recipient')+'\n'+address)
  if(pool)console.log('Loopback trial pool · shares and the public ID stay on this computer.')
  if((await ask('Start CPU mining? [y/N] ')).toLowerCase()!=='y')return
 }
 const job=await connect(address,pool)
 const hash=engine(job.seed,address)
 let n=0,hits=0,paused=false,exit=false,drawAt=0,hashLabel='',active=0,estimate=''
 const start=performance.now()
 const key=b=>{const c=b.toString().toLowerCase();if(c==='q'||c==='\x03'||c==='\x04')exit=true;if(c===' ')paused=!paused}
 if(!test){stdin.setRawMode(true);stdin.resume();stdin.on('data',key)}
 if(ansi)stdout.write('\x1b[?1049h\x1b[?25l')
 try{
  while(!exit&&(!test||performance.now()-start<3000)){
   const now=performance.now()
   let wait=100
   if(!paused){
    const result=search(hash,n)
    wait=(performance.now()-now)*.65/.35
    n=result.n;hashLabel=result.last
    for(const share of result.found){await job.submit(share);hits++}
    if(pool&&result.found.length)estimate=(await job.estimate())+' simulated wGH0ST'
   }
   if(now>=drawAt){
    drawAt=now+(ansi?100:1000)
    const status=(paused?'PAUSED':'RUNNING')+'    '+(active?Math.round(n*1000/active).toLocaleString():'—')+' H/s    '+hits+' shares'
    if(ansi){
     stdout.write('\x1b[H\x1b[2J'+gold('  ARQ   /   QUANTUM LATTICE      LOCAL TRIAL')+'\n'+
      gold(lattice(paused?0:(now-start)/800,stdout.columns))+'\n '+status+'\n '+n.toLocaleString()+' attempts    '+hashLabel.slice(0,22)+'...\n '+
      (practice?'Practice ID  ':'Wallet  ')+address.slice(0,12)+'...'+address.slice(-10)+'\n '+estimate+'   No payouts\n Space  pause / resume     Q  stop\n')
    }else console.log(status)
   }
   const running=!paused
   await delay(wait)
   if(running)active+=performance.now()-now
  }
 }finally{
  if(!test){stdin.off('data',key);stdin.setRawMode(false);stdin.pause()}
  if(ansi)stdout.write('\x1b[?25h\x1b[?1049l')
  console.log('Stopped. '+n+' hashes, '+hits+' verified trial shares. No payouts.')
 }
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
