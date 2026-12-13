// Uses the lockfiles from evm and ops/rabby. All cryptography runs locally.
const fs=require('node:fs'), path=require('node:path'), {execFileSync}=require('node:child_process')
const esbuild=require('../../../ops/rabby/node_modules/esbuild')
const root=path.resolve(__dirname,'../../..')
const keys=fs.readFileSync(path.join(root,'bin/arq-local-validator/src/mainnet/category5-roster.bin'))
const example=execFileSync('python3',['-B',path.join(__dirname,'sample.py')],{encoding:'utf8'})
esbuild.buildSync({
  entryPoints:[path.join(__dirname,'app.mjs')],bundle:true,format:'iife',minify:true,
  outfile:path.join(__dirname,'check.js'),target:'es2022',legalComments:'eof',
  define:{EXAMPLE:example.trim(),LOOKUP_ENABLED:JSON.stringify(process.argv.includes('--lookup')),
          PINNED_KEYS:JSON.stringify(keys.toString('base64'))}
})
