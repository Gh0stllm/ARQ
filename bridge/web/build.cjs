// The public bridge is status-only. Always build into an empty directory.
const fs=require('node:fs'),path=require('node:path')
// Older builds passed a wallet and GL3 directory before the output path.
// Never copy either directory into this site.
if(![3,5].includes(process.argv.length))throw Error('Supply a bridge output directory.')
const dest=path.resolve(process.argv.at(-1))
fs.mkdirSync(dest,{recursive:true})
if(fs.readdirSync(dest).length)throw Error('Choose an empty output directory to exclude stale bridge bundles.')
for(const f of ['index.html','status.css'])fs.copyFileSync(path.join(__dirname,'status',f),path.join(dest,f))
for(const f of ['assets','_headers','_redirects'])fs.cpSync(path.join(__dirname,f),path.join(dest,f),{recursive:true})
