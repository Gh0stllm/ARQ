// Public, read-only regression checks. No prompts or payments are submitted.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const base=process.env.ARQ_EXPLORER||'https://explorer.arq.fyi'
async function main(){
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try{
    for(const width of [1280,375]){
      const page=await browser.newPage({viewport:{width,height:860},reducedMotion:'reduce'})
      const errors=[]
      page.on('pageerror',e=>errors.push(e.message))
      page.on('request',r=>{
        if(/\/ai\/(?:worker\.js|engine\.wasm|.*\.bin)(?:\?|$)/.test(r.url())||r.method()==='POST')errors.push(r.url())
      })
      await page.goto(base+'/#ai/runs/61486',{waitUntil:'domcontentloaded'})
      await page.waitForSelector('#replay:enabled')
      assert.equal(await page.textContent('#run-prompt'),'Hello')
      await page.click('#replay')
      await page.waitForFunction(()=>document.querySelector('#run-answer').textContent===',')
      await page.selectOption('#run-choose','59260')
      await page.waitForFunction(()=>document.querySelector('#run-prompt').textContent==='The capital of France is')
      assert.equal(await page.locator('#composer').count(),0)
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2))
      await page.goto(base+'/#ai',{waitUntil:'domcontentloaded'})
      await page.waitForURL('https://gpt2.arq.fyi/')
      await page.fill('#prompt','A small dog')
      await page.waitForSelector('#send:enabled')
      assert.deepEqual(errors,[])
      await page.close()
    }
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
