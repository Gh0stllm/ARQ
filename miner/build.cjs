const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const deps=path.resolve('../../gh0st-wallet/extension/node_modules')
const es=require(deps+'/esbuild')
const bundle=(name,server=false,define={})=>es.buildSync({entryPoints:[name+'.js'],nodePaths:[deps],bundle:true,platform:server?'node':'browser',format:server?'esm':'iife',target:server?'node22':'es2022',write:false,minify:true,legalComments:'eof',define}).outputFiles[0].text
const out='dist/'
fs.mkdirSync(out,{recursive:true})
for (const filename of ['START HERE.txt','Start on Mac.command','Start on Windows.cmd','start-linux.sh']){
 fs.copyFileSync(path.join('package',filename),out+filename)
}
fs.writeFileSync(out+'arq-miner.mjs',bundle('terminal',true))
fs.writeFileSync(out+'trial-pool.mjs',bundle('pool',true))
fs.writeFileSync(out+'LICENSES.txt',['post-quantum','hashes','curves','ciphers'].map(n=>n+'\n'+fs.readFileSync(deps+'/@noble/'+n+'/LICENSE','utf8')).join('\n')+fs.readFileSync('../../arq-home/site/assets/font-licenses.txt','utf8')+fs.readFileSync('../../arq-home/site/assets/IBM-Plex-Mono-LICENSE.txt','utf8'))
if(fs.existsSync('web.js')){
 const js=bundle('web',false,{WORKER:JSON.stringify(bundle('worker'))}).replaceAll('</script','<\\/script')
 const digest=crypto.createHash('sha384').update(js).digest('base64')
 let html=fs.readFileSync('index.html','utf8').replace('SCRIPT_HASH',digest).replace('SCRIPT_SOURCE',()=>js).replace('STYLE_SOURCE',()=>fs.readFileSync('style.css','utf8'))
 for(const [name,type] of [['arq-icon.png','image/png'],['space-grotesk.ttf','font/ttf'],['editorial.woff2','font/woff2'],['ibm-plex-mono.woff2','font/woff2']]){
  html=html.replaceAll('ASSET/'+name,'data:'+type+';base64,'+fs.readFileSync('../../arq-home/site/assets/'+name).toString('base64'))
 }
 fs.writeFileSync(out+'ARQ Miner.html',html)
}
