// Default to the deployed paused page. Run the interactive preview with an explicit URL.
if (!process.argv[2]) {
const {chromium}=require('playwright'),assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_BIN || undefined,headless:true})
 try{
 for(const host of ['bridge.arq.fyi','bridge.gh0st.fyi']){
 const page=await b.newPage({viewport:{width:375,height:840}})
 let scripts=[]
 page.on('request',req=>{if(req.resourceType()==='script')scripts.push(req.url())})
 for(const path of ['/','/gl3/','/evm/','/return']){
 const r=await page.goto('https://'+host+path,{waitUntil:'domcontentloaded',timeout:18000})
 const u=new URL(page.url())
 assert.equal(r.status(),200)
 assert.equal(u.pathname,'/')
 assert.equal(await page.locator('h1').innerText(),'Bridge paused.')
 assert.equal(await page.locator('form,script,input,button,a[href*="gl3"]').count(),0)
 assert(await page.locator('a[href*="3287a91d"]').count()===1)
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
 }
 assert.deepEqual(scripts,[])
 console.log(host,'OK')
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,170));process.exitCode=1})
} else {
const {chromium}=require('playwright')
const origin=process.argv[2]
;(async()=>{
const browser=await chromium.launch({headless:true})
try{
const page=await browser.newPage({viewport:{width:1400,height:910}})
page.on('pageerror',e=>console.log('error',e.message))
page.on('console',m=>{if(['warning','error'].includes(m.type()))console.log(m.text().slice(0,170))})
page.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url())})
await page.goto(origin,{waitUntil:'domcontentloaded'})
await page.waitForFunction(()=>document.querySelector('#live')?.innerText!=='Checking route',null,{timeout:24000})
console.log('state:',await page.locator('#live').innerText(),await page.title())
await page.screenshot({path:'preview.png',fullPage:true})
await page.click('#how');console.log(await page.locator('#content p').last().innerText());await page.click('#close')
await page.click('#reverse')
await page.setViewportSize({width:375,height:812})
await page.fill('#arq','609f60300bda14baf0c96fff51d7d5e6489a6ca86b8743ed9fd570b4068bbb73')
await page.waitForFunction(()=>document.querySelector('#balance')?.innerText==='Balance 0',null,{timeout:12500}).catch(()=>{})
console.log(await page.locator('#balance').innerText(),await page.locator('#fee').innerText(),await page.evaluate(()=>document.body.scrollWidth))
await page.screenshot({path:'mobile.png',fullPage:true})
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)})
}
