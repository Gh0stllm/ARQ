const fs=require('fs'),path=require('path')
const out='dist/download/'
fs.mkdirSync(out,{recursive:true})
for(const name of fs.readdirSync(out)){
 if(/\.(zip|apk)$/i.test(name)||name==='SHA256SUMS.txt')throw Error('Use an empty distribution directory. Downloads are paused.')
}
fs.copyFileSync('download.html',out+'index.html')
for(const f of ['download.css','assets/space-grotesk.ttf','assets/wallet-128.png'])fs.copyFileSync(f,out+path.basename(f))
