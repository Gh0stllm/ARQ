const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const url=process.argv[2]||'https://bridge.gh0st.fyi'
;(async()=>{
 const b=await chromium.launch()
 try{
  const p=await b.newPage({viewport:{width:1366,height:900},reducedMotion:'reduce'})
  p.setDefaultTimeout(11000)
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.goto(url)
  await p.waitForSelector('.paused')
  await p.fill('#amount','7.123456789')
  await p.click('#storyTab')
  const check=async()=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  for(const dir of ['#inward','#outward']){
   await p.click(dir)
   for(let i=0;i<6;i++){
    assert.equal(await p.innerText('#part'),'STEP 0'+(i+1)+' / 06')
    assert.ok((await p.innerText('#narrative')).length>70)
    await p.click('#more summary')
    assert.ok((await p.innerText('#technical')).length>50)
    await p.click('#more summary')
    if(await p.isVisible('#quorum')){
     for(const n of Array.from({length:12},(_,i)=>i+1))await p.click('#seats button:nth-child('+n+')')
     assert.equal(await p.innerText('#quorumStatus'),'0 of 12 votes')
     for(const n of [1,2,3,4,5,6,7])await p.click('#seats button:nth-child('+n+')')
     assert.equal(await p.locator('#quorumStatus.short').count(),1)
     await p.click('#seats button:nth-child(8)')
     assert.equal(await p.innerText('#quorumStatus'),'8 of 12 votes')
     assert.equal(await p.locator('#quorumStatus.short').count(),0)
    }
    if(i!==5)await p.click('#forward')
   }
  }
  await p.click('#forward');assert.equal(await p.inputValue('#amount'),'7.123456789')
  await p.click('#motion')
  await p.click('#flip, #reverse')
  await p.click('#proof')
  assert.equal(await p.innerText('#topic'),'Two signatures per validator')
  await p.screenshot({path:'quorum.png',fullPage:true,animations:'disabled'})
  for(const width of [320,375,430,760,768,820,1080,1440]){
   await p.setViewportSize({width,height:810})
   await check();await p.click('#moveTab');await check()
   await p.click('#storyTab')
  }
  await p.click('#auto');assert.equal(await p.locator('#auto').getAttribute('aria-label'),'Play walkthrough')
  await p.click('#moveTab')
  await p.keyboard.press('ArrowRight')
  assert.equal(await p.locator('#storyTab').getAttribute('aria-selected'),'true')
  await p.waitForFunction(()=>document.querySelector('#part').textContent.includes('02'),null,{timeout:23000})
  assert.deepEqual(errors,[])
  console.log('Passed all 12 chapters, quorum changes, reduced motion, autoplay, keyboard and 8 widths.')
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
