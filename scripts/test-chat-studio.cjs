// Route all requests locally. No API calls or sponsor spending.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const path=require('node:path')
const root=path.resolve(__dirname,'../sites')
const chain='405e019897ec72c5c9b02c4934ae2ed25ae70d7b0680fca5ea2fa788cd661293'
const job='a'.repeat(64)
async function exercise(browser,gpt,mobile){
  const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1440,height:900},serviceWorkers:'block'})
  page.setDefaultTimeout(6500)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  let submits=0,resumes=0,id,release=false
  const home=gpt?'https://gpt2.arq.fyi/':'https://qwen.arq.fyi/public.html'
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url()),p=url.pathname
    assert.equal(url.origin,new URL(home).origin)
    if(p==='/profile')return route.fulfill({json:{chain,chunk:100,decoder:'H2',height:34,online:true,occupied:0,capacity:10}})
    if(p==='/api/status')return route.fulfill({json:{ready:true,block:{height:501,votes:4,count:1,txs:[{hash:job,action:'Payment'}]}}})
    if(req.method()==='POST'){
      const body=req.postDataJSON()
      if(p==='/api/public'||p==='/run'){
        submits++
        id=gpt?body.request:body.id
        if(!gpt)assert.equal(body.consent,'publish-this-prompt-and-output-v1')
      }else{
        assert.equal(p,gpt?'/resume':'/api/public-status')
        assert.deepEqual(body,gpt?{request:id}:{id})
        resumes++
      }
      if(!gpt)return route.fulfill({json:{id,request:job,state:release?'complete':'running',fee:14740000,
        heights:release?[501,502,503,504,505,506]:[501],text:'Question answered <img src=x>'}})
      const count=120
      const first={event:'slot',height:35,job,dual_votes:4,root:chain,ids:Array(100).fill(345),offset:0,
        fee:100000+80000*((body.prompt?.length??1)-1)+110000*count,elapsed_s:2}
      const last={...first,fee:0,height:36,ids:Array(20).fill(345),offset:100}
      const messages=[first,first,{...last,dual_votes:mobile?3:4},{event:'complete',job}]
      return route.fulfill({body:messages.map(m=>JSON.stringify(m)).join('\n')+'\n'})
    }
    const rel=p==='/'?'ai-trial/index.html':gpt&&p==='/app.js'?'ai-trial/app.js':
      p.startsWith('/tokenizer.')?'explorer/ai'+p:'qwen'+p
    return route.fulfill({path:path.join(root,rel),headers:{'Content-Security-Policy':"default-src 'self'; style-src 'self'; form-action 'none'"}})
  })
  await page.goto(home)
  await page.waitForSelector('#health.online')
  const shot=async tag=>{
    if(!process.env.SHOTS)return
    await page.evaluate(()=>document.fonts.ready)
    await page.screenshot({path:path.join(process.env.SHOTS,(gpt?'g':'q')+(mobile?'m':'d')+tag+'.png')})
  }
  await shot('start')
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('#send').getBoundingClientRect().right<=innerWidth))
  const q=page.locator('#question'),send=page.locator('#send')
  await page.locator('#starters button').first().click()
  assert.equal(submits,0)
  if(gpt){
    await page.selectOption('#limit','120')
    await q.fill('the '.repeat(16))
    assert(await send.isDisabled())
    await q.fill('hello')
  }else{
    assert(await send.isDisabled())
    await page.check('#ok')
    await q.fill('What is ARQ?')
    assert(!(await page.isChecked('#ok')))
    await page.check('#ok')
  }
  await send.click()
  if(!gpt){
    await page.waitForSelector('#messages .identity a')
    await page.reload()
    release=true
  }
  const invalid=gpt&&mobile
  await page.locator('#messages .summary').filter({hasText:invalid?'Incomplete receipt':'Complete ·'}).waitFor({timeout:11500})
  assert.equal(submits,1)
  assert.equal(await page.locator('.answer img').count(),0)
  if(gpt)assert.equal(await page.locator('progress').evaluate(e=>e.value),invalid?100:120)
  else{
    assert(resumes>0)
    assert.equal(await page.locator('#trace a').count(),6)
    assert.equal(await page.locator('.identity a').getAttribute('href'),'https://explorer.arq.fyi/qwen/runs.html#'+job)
    assert.equal(await page.isChecked('#ok'),false)
  }
  await shot('result')
  if(mobile){
    await page.click('#health')
    await page.waitForSelector('#activity')
    await page.click('#fold')
  }
  if(!invalid){
    await page.click(mobile?'#miniNew':'#new')
    assert.equal(await q.inputValue(),'')
    assert(await send.isDisabled())
  }
  assert.deepEqual(errors,[])
  console.log(gpt?'GPT-2':'Qwen',mobile?'mobile':'desktop','OK',submits,'submit,',resumes,'resume(s)')
  await page.close()
}
;(async()=>{
  const browser=await chromium.launch({headless:true,channel:'chrome'})
  try{await Promise.all([false,true].flatMap(gpt=>[false,true].map(m=>exercise(browser,gpt,m))))}
  finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
