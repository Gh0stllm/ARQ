// The public bridge is status-only. Always build into an empty directory.
const fs=require('node:fs'),path=require('node:path')
const [,legacy,dest]=process.argv.slice(2).map(a=>path.resolve(a))
fs.mkdirSync(dest,{recursive:true})
if(fs.readdirSync(dest).length)throw Error('Choose an empty output directory to exclude stale bridge bundles.')
for(const f of ['index.html','status.css'])fs.copyFileSync(path.join(__dirname,'status',f),path.join(dest,f))
for(const f of ['assets','_headers','_redirects'])fs.cpSync(path.join(__dirname,f),path.join(dest,f),{recursive:true})
fs.cpSync(legacy,path.join(dest,'gl3'),{recursive:true})
for(const name of fs.readdirSync(legacy).filter(f=>/\.(mjs|html|css)$/.test(f))){
 const file=path.join(dest,'gl3',name)
 fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/(["'(])\/(assets\/|wallet\.mjs|vendor\/|fonts\/|public-config\.json)/g,'$1/gl3/$2'))
}
