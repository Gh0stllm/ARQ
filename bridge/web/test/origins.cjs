// Unit checks for the two exact bridge origins. No connections or signing.
const vm=require('node:vm'), fs=require('node:fs'), path=require('node:path')
const assert=require('node:assert/strict')
const src=file=>fs.readFileSync(path.join(__dirname,'../wallet',file+'.js'),'utf8')
const allowed=['https://bridge.arq.fyi','https://bridge.gh0st.fyi']
for(const origin of [...allowed,'https://docs.arq.fyi','http://bridge.arq.fyi','https://bridge.arq.fyi.example.org']){
 for(const pathname of ['/','/gl3/']){
  for(const frameId of [0,1]){
   const allow=allowed.includes(origin)&&pathname==='/'&&!frameId
   const window={postMessage:()=>announced=true,addEventListener(){}}
   let announced=false,receive,requested=false
   vm.runInNewContext(src('content'),{window,addEventListener(){},top:frameId?{}:window,location:{origin,pathname}})
   assert.equal(announced,allow)
   const chrome={runtime:{id:'test',onMessage:{addListener:f=>receive=f},getURL:x=>x},
    tabs:{onRemoved:{addListener(){}}},windows:{create(){requested=true;return Promise.resolve({tabs:[{id:2}]})}}}
   vm.runInNewContext(src('worker'),{chrome,crypto:require('node:crypto'),setTimeout(){}})
   receive({bridgeRequest:true,method:'arq_connect'},{origin,url:origin+pathname,id:'test',frameId,tab:{id:1}},()=>{})
   assert.equal(requested,allow)
  }
 }
}
console.log('PASS exact origins, top frame and root route')
