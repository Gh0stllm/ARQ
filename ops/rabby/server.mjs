import {createServer} from 'node:http'
import fs from 'node:fs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {projection,CHAIN} from './view.mjs'
import assert from 'node:assert/strict'

const directory='/var/lib/arq-public/view'
const code=Buffer.from(fs.readFileSync('watch.hex','utf8'),'hex')
const run=promisify(execFile)
const marker=(process.env.STATE_DIRECTORY||'.')+'/last-view.json'
let last=fs.existsSync(marker)?JSON.parse(fs.readFileSync(marker)):null
let current,verifiedAt=0
const fresh=t=>Date.now()-t<20000&&Date.now()-t>=-2000
const readHead=()=>JSON.parse(fs.readFileSync(directory+'/head.json'))
async function refresh(){
 try{
  const head=readHead()
  assert(head.chain===CHAIN&&Number.isSafeInteger(head.height)&&head.height>=4)
  if(last){
   assert(head.height>=last.h)
   if(head.height===last.h){
    assert(head.root===last.root)
    if(current)return
   }
  }
  const stamp=fs.statSync(directory+'/blocks/'+head.height+'.json').mtimeMs
  assert(fresh(stamp))
  const {stdout}=await run('./rabby-view',[directory,'voting.bin'],{timeout:3500,maxBuffer:5000000})
  const next=await projection(stdout,Math.floor(stamp/1000),code)
  assert(next.h===head.height&&next.root===head.root)
  if(last&&next.h===last.h+1)assert(next.parent===last.root)
  if(readHead().height!==next.h)return
  const pin={h:next.h,root:next.root}
  fs.writeFileSync(marker+'.new',JSON.stringify(pin),{mode:0o600})
  fs.renameSync(marker+'.new',marker)
  last=pin
  current=next
  verifiedAt=stamp
 }catch{
  // Publication is atomic per file. Retry if caught between snapshot and head.
  if(!fresh(verifiedAt))current=undefined
 }finally{setTimeout(refresh,500)}
}
const error=(id,code,message)=>({jsonrpc:'2.0',id,error:{code,message}})
async function handle(view,q){
 if(!q||q.jsonrpc!=='2.0'||typeof q.method!=='string'||!Array.isArray(q.params??[])||
   !(q.id==null||Number.isSafeInteger(q.id)||typeof q.id==='string'&&q.id.length<=128)){
  return error(null,-32600,'Invalid request')
 }
 const id=q.id??null
 if(!view)return error(id,-32002,'No fresh certified ARQ state')
 try{
  const result=await view.rpc(q.method,q.params??[])
  return {jsonrpc:'2.0',id,result}
 }catch(e){return error(id,e.rpc??-32603,e.rpc?e.message:'Read failed')}
}
const server=createServer({requestTimeout:6000,headersTimeout:5000},async(req,res)=>{
 const reply=(status,body)=>{
  res.writeHead(status,{'Cache-Control':'no-store','Content-Type':'application/json',
   'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS',
   'Access-Control-Allow-Headers':'Content-Type','X-Content-Type-Options':'nosniff'})
  res.end(body?JSON.stringify(body):undefined)
 }
 if(req.url!=='/rabby/rpc')return reply(404)
 if(req.method==='OPTIONS')return reply(204)
 if(req.method!=='POST')return reply(405)
 if(req.headers['content-type']?.split(';')[0].trim()!=='application/json')return reply(415)
 let len=0,raw=[]
 try{
  for await(const part of req){
   len+=part.length
   if(len>16384)return reply(413)
   raw.push(part)
  }
  const value=JSON.parse(Buffer.concat(raw).toString())
  const batch=Array.isArray(value)
  const list=batch?value:[value]
  if(!list.length||list.length>24)return reply(200,error(null,-32600,'Invalid batch'))
  const view=fresh(verifiedAt)?current:null
  const results=await Promise.all(list.map(q=>handle(view,q)))
  reply(200,batch?results:results[0])
 }catch{reply(200,error(null,-32700,'Invalid JSON'))}
})
refresh()
server.maxConnections=64
server.listen(18792,'127.0.0.1')
