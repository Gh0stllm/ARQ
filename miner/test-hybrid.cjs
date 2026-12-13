// Bundle only for this test. Keep the published miner and its ZIP untouched.
const path=require('node:path')
const {spawnSync}=require('node:child_process')
const local=path.join(__dirname,'node_modules')
const deps=require('node:fs').existsSync(path.join(local,'esbuild'))?local:path.resolve(__dirname,'../../gh0st-wallet/extension/node_modules')
const bundle=require(deps+'/esbuild').buildSync({
 entryPoints:[path.join(__dirname,'check-hybrid.js')],bundle:true,platform:'node',format:'esm',
 nodePaths:[deps],write:false
})
const logs=process.argv.slice(2)
if(!logs.length)throw Error('Pass at least one hybrid JSONL run')
for(const log of logs){
 const p=spawnSync(process.execPath,['--input-type=module','-',log],{
  input:bundle.outputFiles[0].contents,stdio:['pipe','inherit','inherit']
 })
 if(p.error)throw p.error
 if(p.status!==0)process.exit(1)
}
