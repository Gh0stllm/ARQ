// Run after building the native bridge and the hosted wallet.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const [bridge,wallet]=process.argv.slice(2)
const src=file=>path.join(wallet,file),out=file=>path.join(bridge,file)
fs.cpSync(src('evm'),out('evm'),{recursive:true})
for(const file of ['space-grotesk.ttf','ibm-plex-mono.woff2','wallet-128.png'])fs.copyFileSync(src('assets/'+file),out('assets/'+file))
const page=fs.readFileSync(src('evm/index.html'),'utf8')
const integrity=page.match(/integrity="(sha384-[^"]+)"/)[1]
assert.equal(integrity,'sha384-'+require('node:crypto').createHash('sha384').update(fs.readFileSync(out('evm/wallet.js'))).digest('base64'))
fs.writeFileSync(out('evm/index.html'),page.replace('← Back to GH0ST Wallet','← Native ARQ bridge').replace('<a href="../"><img','<a href="https://wallet.arq.fyi/evm/"><img'))
const routes=fs.readFileSync(src('_redirects'),'utf8').split('\n').filter(r=>r.startsWith('/evm/'))
assert(routes.length>=6)
fs.appendFileSync(out('_redirects'),'\n'+routes.join('\n')+'\n')
fs.appendFileSync(out('_headers'),"\n/evm/*\n  Cache-Control: no-store\n  Content-Security-Policy: default-src 'none'; script-src '"+integrity+"'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'\n")
