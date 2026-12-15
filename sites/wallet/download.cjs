const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict')
const out='dist/download/',dir=path.resolve('../../gh0st-wallet/releases/0.9.2')
fs.mkdirSync(out,{recursive:true})
const files={'@APK@':'GH0ST-Wallet-0.9.2-beta.apk','@ZIP@':'GH0ST-Wallet-0.9.2-Chrome.zip'}
const sums=fs.readFileSync(path.join(dir,'SHA256SUMS.txt'),'utf8')
let html=fs.readFileSync('download.html','utf8')
for(const [tag,name] of Object.entries(files)){
 const buf=fs.readFileSync(path.join(dir,name)),digest=crypto.createHash('sha256').update(buf).digest('hex')
 assert(sums.split('\n').includes(digest+'  '+name)&&html.includes(tag)&&html.includes('/download/'+name))
 html=html.replace(tag,digest)
 fs.writeFileSync(out+name,buf)
}
fs.writeFileSync(out+'index.html',html)
fs.writeFileSync(out+'SHA256SUMS.txt',sums)
for(const f of ['download.css','assets/space-grotesk.ttf','assets/wallet-128.png'])fs.copyFileSync(f,out+path.basename(f))
assert.deepEqual(fs.readdirSync(out).sort(),['index.html','SHA256SUMS.txt','download.css','space-grotesk.ttf','wallet-128.png',...Object.values(files)].sort())
