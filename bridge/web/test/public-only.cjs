// Test both builder argument layouts and reject stale files on the public bridge.
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'bridge-site-'))
const builder = path.resolve(__dirname,'../build.cjs')
try {
  const old = path.join(root,'old')
  fs.mkdirSync(old)
  fs.writeFileSync(path.join(old,'app.mjs'),'throw Error("old route")')
  for(const args of [[],[old,old]]) {
    const dest = path.join(root,String(args.length))
    execFileSync(process.execPath,[builder,...args,dest])
    const files=fs.readdirSync(dest,{recursive:true})
    assert(!files.some(x=>/gl3|wallet\.mjs|\.(?:js|mjs|zip|wasm|json)$/i.test(x)))
    const html=fs.readFileSync(path.join(dest,'index.html'),'utf8')
    assert.match(html,/Bridge paused/)
    assert(!/<script|<form|gl3|0xda369b5a/i.test(html))
    const rules=fs.readFileSync(path.join(dest,'_redirects'),'utf8').split('\n')
    for(const p of ['gl3','evm','fast','legacy','deposit','withdraw','fund','return']){
      for(const suffix of ['','/*']) assert(rules.includes('/'+p+suffix+' / 302!'))
    }
    assert.throws(()=>execFileSync(process.execPath,[builder,dest],{stdio:'pipe'}))
  }
  console.log('PASS clean status build, no legacy assets, stale output rejected')
}finally{fs.rmSync(root,{recursive:true,force:true})}
