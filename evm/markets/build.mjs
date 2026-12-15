import fs from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('.',import.meta.url))
const folder=process.argv[2]
if(!folder)throw Error('Choose an empty output folder')
const domain=process.argv.includes('--custom')
const url=name=>domain?'https://'+name+'.arq.fyi/':'https://arq-'+name+'-gh0st.netlify.app/'
for(const mode of ['launch','dex']){
 const output=join(folder,mode)
 fs.mkdirSync(join(output,'assets'),{recursive:true})
 for(const name of ['app.mjs','art.mjs','math.mjs','_headers','style.css'])fs.copyFileSync(join(root,'web',name),join(output,name))
 for(const name of ['arq-icon.png','editorial.woff2','space-grotesk.ttf','ibm-plex-mono.woff2','font-licenses.txt','IBM-Plex-Mono-LICENSE.txt']){
  const source=join(root,'../../sites/qwen/assets',name)
  fs.copyFileSync(fs.existsSync(source)?source:join(root,'../../../arq-home/site/assets',name),join(output,'assets',name))
 }
 const page=fs.readFileSync(join(root,'web/index.html'),'utf8').replaceAll('MODE',mode).replaceAll('TITLE',mode==='launch'?'Launchpad':'DEX').replaceAll('DEX_URL',url('dex')).replaceAll('LAUNCH_URL',url('launch'))
 fs.writeFileSync(join(output,'index.html'),page)
}
