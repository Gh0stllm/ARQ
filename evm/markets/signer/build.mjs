import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import {join} from 'node:path'
import {artifacts} from '../artifacts.mjs'
const here=fileURLToPath(new URL('.',import.meta.url))
const out=process.argv[2]
if(!out)throw Error('Choose a signer build directory')
const require=createRequire(import.meta.url)
const esbuild=require(process.env.ARQ_ESBUILD||join(here,'../../../../gh0st-wallet/extension/node_modules/esbuild'))
const dest=join(out,'protected')
fs.mkdirSync(dest,{recursive:true})
const js=join(dest,'protected.js')
await esbuild.build({entryPoints:[join(here,'app.mjs')],outfile:js,plugins:[artifacts],bundle:true,minify:true,platform:'browser',target:'es2022'})
const hash='sha384-'+createHash('sha384').update(fs.readFileSync(js)).digest('base64')
fs.writeFileSync(join(dest,'index.html'),fs.readFileSync(join(here,'index.html'),'utf8').replace('APP_HASH',hash))
fs.copyFileSync(join(here,'style.css'),join(dest,'style.css'))
const headers=join(out,'_headers'), redirects=join(out,'_redirects')
const h=fs.readFileSync(headers,'utf8')
if(!h.includes("script-src 'sha384-"))throw Error('Signer CSP missing')
fs.writeFileSync(headers,h.replace(/script-src ('sha384-[^']+')( 'sha384-[^']+')?;/,"script-src $1 '"+hash+"';"))
if(!fs.readFileSync(redirects,'utf8').includes('/protected/rpc '))fs.appendFileSync(redirects,'\n/protected/rpc https://rpc.arq.fyi/ 200!\n')
