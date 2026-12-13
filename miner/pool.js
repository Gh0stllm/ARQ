// Loopback trial pool. No private wallets or mainnet routing.
import http from 'node:http'
import {readFileSync} from 'node:fs'
import {random,verify,valid} from './work.js'
import {allocation,unit} from './rewards.mjs'
const host='127.0.0.1:7331',site='http://'+host
const page=readFileSync(new URL('./ARQ Miner.html',import.meta.url))
const jobs=new Map(),shares=new Map()
const day=()=>new Date().toISOString().slice(0,10)
let current=day()
function token(s){if(!valid(s))throw Error('Bad token');return s}
function answer(path,data){
 if(current!==day()){current=day();jobs.clear();shares.clear()}
 const now=Date.now()
 for(const [key,x] of jobs)if(x.until<=now)jobs.delete(key)
 if(path==='/job'){
  if(jobs.size>=128)throw Error('Trial full')
  const seed=random()
  jobs.set(seed,{address:token(data.address),until:now+3600000,seen:new Set()})
  return {seed,trial:true}
 }
 if(path==='/share'){
  const job=jobs.get(token(data.seed))
  if(!job||job.address!==data.address||job.seen.has(data.nonce)||job.seen.size>=100000||
   !verify(data.seed,job.address,data))throw Error('Invalid, duplicate or expired share')
  job.seen.add(data.nonce)
  shares.set(job.address,(shares.get(job.address)||0)+1)
  return {accepted:true,trial:true}
 }
 if(path==='/estimate'){
  const a=token(data.address)
  // Explicit example balances for a hypothetical day. No real funds are credited.
  const model=allocation(950n*unit,250n*unit,shares)
  return {trial:true,day:current,units:model.rows.find(x=>x.address===a)?.units||'0'}
 }
 throw Error('Unknown route')
}
http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Frame-Options','DENY')
 res.setHeader('X-Content-Type-Options','nosniff')
 try{
  if(req.headers.host!==host||(req.headers.origin&&req.headers.origin!==site))throw Error()
  if(req.url==='/'&&req.method==='GET'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(page)}
  if(req.method!=='POST'||req.headers['content-type']!=='application/json')throw Error()
  let raw=''
  for await(const part of req){raw+=part;if(raw.length>1024)throw Error()}
  res.setHeader('Content-Type','application/json')
  res.end(JSON.stringify(answer(req.url,JSON.parse(raw))))
 }catch{res.writeHead(400);res.end('Trial job rejected. Start a new session.')}
}).listen(7331,'127.0.0.1',()=>console.log('ARQ local trial · '+site+' · Simulated 950 wGH0ST fund + 20% of 250 in fees. Payouts off. Ctrl+C to exit.'))
