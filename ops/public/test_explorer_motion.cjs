// Replay historical heights in the browser. No transactions are submitted.
// Set ARQ_EXPLORER to a preview origin to test a draft.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const base=process.env.ARQ_EXPLORER || 'https://explorer.arq.fyi'
async function main(){
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try{
    for(const [height,kind] of [[61486,'gpt2'],[61228,'qwen'],[62214,'qwen'],[62128,'qwen']]){
      const page=await browser.newPage({reducedMotion:'no-preference'})
      const errors=[]
      page.on('pageerror',e=>errors.push(e.message))
      const api=async path=>{
        const res=await page.request.get(base+'/v1/'+path)
        assert(res.ok())
        return res.json()
      }
      const record=await api('blocks/'+height)
      assert.equal(record.height,height)
      assert.equal(record.profile,'ARQ_CAT5_BLOCK_V1')
      assert.equal(record.votes,4)
      const history=(await api('blocks?limit=26&before='+height)).blocks
      assert.equal(history[0].height,height-1)
      let tip=height-1
      await page.route('**/v1/status',route=>route.fulfill({json:{
        height:tip,idle_block_target_seconds:5,
        pending_ai:tip<height?{kind,height}:null
      }}))
      await page.route('**/v1/blocks?*',async route=>{
        const url=new URL(route.request().url())
        const before=Number(url.searchParams.get('before')||tip+1)
        const limit=Number(url.searchParams.get('limit'))
        const blocks=[record,...history].filter(b=>b.height<before&&b.height<=tip).slice(0,limit)
        await route.fulfill({json:{height:tip,blocks}})
      })
      await page.goto(base+'/',{waitUntil:'domcontentloaded'})
      const phase=async state=>page.waitForFunction(({state,height})=>{
        const el=document.querySelector('#ai-signal')
        return el&&!el.hidden&&el.textContent.includes('#'+height+' · '+state)
      },{state,height},{timeout:16000})
      await phase('Voting')
      const canvas=()=>page.locator('#lattice').evaluate(c=>c.toDataURL())
      const frame=await canvas()
      await page.waitForTimeout(260)
      assert.ok(await canvas()!==frame)
      tip=height
      await phase('Confirmed')
      if(height===62214)assert.match(await page.textContent('#ai-signal'),/Qwen inference/)
      if(height===62128)assert.match(await page.textContent('#ai-signal'),/Qwen model/)
      await page.waitForSelector('#seat-lights .lit:nth-child(4)')
      assert.equal(await page.textContent('#tip'),String(height))
      console.log(kind,height,await page.textContent('#ai-signal'))
      assert.deepEqual(errors,[])
      await page.close()
    }
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
