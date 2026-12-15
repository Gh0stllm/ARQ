import fs from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('.',import.meta.url))
const folder=process.argv[2]
if(!folder)throw Error('Choose an empty output folder')
const real=process.argv.includes('--mainnet')
const fixture=process.argv.includes('--fixture')
if(real&&fixture)throw Error('Select one build')
const domain=process.argv.includes('--custom')
if(real&&!domain)throw Error('Custom domains required')
const url=name=>domain?'https://'+name+'.arq.fyi/':'https://arq-'+name+'-gh0st.netlify.app/'
for(const mode of ['launch','dex']){
 const output=join(folder,mode)
 fs.mkdirSync(join(output,'assets'),{recursive:true})
 fs.copyFileSync(join(root,'web/luma.png'),join(output,'assets/luma.png'))
 for(const name of ['app.mjs','_headers','style.css'])fs.copyFileSync(join(root,'web',name),join(output,name))
 for(const name of ['arq-icon.png','editorial.woff2','space-grotesk.ttf','ibm-plex-mono.woff2','font-licenses.txt','IBM-Plex-Mono-LICENSE.txt']){
  const source=join(root,'../../sites/qwen/assets',name)
  fs.copyFileSync(fs.existsSync(source)?source:join(root,'../../../arq-home/site/assets',name),join(output,'assets',name))
 }
 let page=fs.readFileSync(join(root,'web/index.html'),'utf8').replaceAll('MODE',mode).replaceAll('TITLE',mode==='launch'?'Launchpad':'DEX').replaceAll('DEX_URL',url('dex')).replaceAll('LAUNCH_URL',url('launch'))
 if(!real&&!fixture){
  const body=fs.readFileSync(join(root,'web/pending.html'),'utf8').replaceAll('TITLE',mode==='launch'?'Launchpad':'DEX').replaceAll('DEX_URL',url('dex')).replaceAll('LAUNCH_URL',url('launch'))
  page=page.replace('<html lang','<html class="pending" lang').replace(/<main class="wrap">[\s\S]*?<\/main>/,'<main class="wrap">'+body+'</main>').replace(/<dialog[\s\S]*?<\/dialog>/,'').replace('ARQ · ','Luma · ARQ · ')
 }
 if(real||fixture){
  const {factoryAddress,expectedFactory}=await import('./release.mjs')
  if(real&&factoryAddress!==expectedFactory)throw Error('Verified factory required')
  const {createRequire}=await import('node:module')
  const {artifacts}=await import('./artifacts.mjs')
  const esbuild=createRequire(import.meta.url)(process.env.ARQ_ESBUILD||join(root,'../../../gh0st-wallet/extension/node_modules/esbuild'))
  const mocks=fixture?[{name:'fixture',setup(b){
   b.onResolve({filter:/release\.mjs$/},()=>({path:'release',namespace:'fixture'}))
   b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const activation=93200,factoryAddress="'+expectedFactory+'";'}))
  }}]:[]
  await esbuild.build({entryPoints:[join(root,'web/mainnet.mjs')],outfile:join(output,'app.mjs'),plugins:[artifacts,...mocks],bundle:true,minify:true,target:'es2022',format:'esm'})
  page=page.replace('<span class="tag">Preview</span><span>Practice with simulated balances. No wallet signatures or real trades.</span>',
   '<span class="tag">'+(fixture?'TEST ONLY':'Mainnet')+'</span><span>8 markets · Up to 10 wGH0ST per pool · <a href="https://signer.arq.fyi/protected/">Protected account ↗</a></span>')
   .replace('Your launches','Markets').replace('Your swaps','Markets').replace('Reset preview','Refresh')
   .replace('The proposed contracts','These contracts').replace('Mainnet still needs the contract-level account check. This preview uses no keys.','Verify the ticker, price and minimum received in GH0ST Wallet before signing.')
   .replace(/<details><summary>What happens to my preview.*?<\/details>/,'<details><summary>What are the risks?</summary><p>Anyone with a protected account can launch a token. Names can be copied. Check its contract address. Fees can remain locked after all tokens are sold. A token may have no buyers.</p></details>')
   .replaceAll('<button class="action">','<button class="action" disabled>')
   .replace('id="max"','id="max" hidden').replace('>NOVA</span>','>ARQ</span>')
  if(page.includes('preview')||page.includes('Practice'))throw Error('Review mainnet copy')
 }
 fs.writeFileSync(join(output,'index.html'),page)
}
