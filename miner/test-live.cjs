const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto')
;(async()=>{
 const site='https://mine.arq.fyi/'
 const ip=process.env.CHECK_IP
 const b=await chromium.launch(ip?{args:['--host-resolver-rules=MAP mine.arq.fyi '+ip]}:{})
 try{
 const ctx=await b.newContext({viewport:{width:1350,height:900},acceptDownloads:true})
 const p=await ctx.newPage()
 p.setDefaultTimeout(15000)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,120))})
 p.on('request',r=>{if(r.method()!=='GET'||(!r.url().startsWith(site)&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:')))errors.push('unexpected request')})
 const resp=await p.goto(site)
 assert.equal(resp.status(),200)
 assert.equal(p.url(),site)
 assert(resp.headers()['content-security-policy'].includes("connect-src 'none'"))
 assert.deepEqual(await resp.body(),fs.readFileSync('public/index.html'))
 await p.getByText('PUBLIC TRIAL',{exact:true}).waitFor()
 assert((await p.innerText('body')).includes('PAYOUTS OFF'))
 assert.equal(await p.innerText('#attempts'),'0')
 await p.screenshot({path:process.env.D+'/public-trial.png',fullPage:true})
 await p.click('#get')
 const [file]=await Promise.all([p.waitForEvent('download'),p.locator('a[download]').click()])
 const bytes=fs.readFileSync(await file.path())
 assert.deepEqual(bytes,fs.readFileSync('public/arq-miner.zip'))
 console.log('Verified download SHA-256',crypto.createHash('sha256').update(bytes).digest('hex'))
 await p.click('#close');await p.click('#wallet')
 assert.equal(await p.locator('input[type=password],input[type=file]').count(),0)
 assert.equal(await p.getAttribute('a[href*="wallet.arq.fyi"]','href'),'https://wallet.arq.fyi/')
 await p.click('#close')
 await p.click('#toggle')
 await p.waitForFunction(()=>Number(document.querySelector('#shares').textContent)>0)
 await p.click('#stop')
 for(const width of [320,375,390,420,768,1024,1280]){
  await p.setViewportSize({width,height:820});await p.waitForTimeout(150)
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow '+width)
  if(width===390)await p.screenshot({path:process.env.D+'/public-trial-mobile.png',fullPage:true})
 }
 assert.deepEqual(errors,[])
 console.log('Verified live consent, share, stop, trial labels, no secret input, security headers, responsive sizes and ZIP.')
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,350));process.exitCode=1})
