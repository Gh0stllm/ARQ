const fs = require('node:fs')
const solc = require('solc')
const esbuild = require('esbuild')
const path = require('node:path')
const out = process.env.DIST || 'dist'
fs.mkdirSync(out,{recursive:true})
const input = { language:'Solidity', sources:{'Watch.sol':{content:fs.readFileSync('Watch.sol','utf8')}},
 settings:{ optimizer:{enabled:true,runs:200},evmVersion:'shanghai',
 outputSelection:{'*':{'*':['evm.deployedBytecode.object','storageLayout']}}}}
const result = JSON.parse(solc.compile(JSON.stringify(input)))
if (result.errors?.length) throw Error(JSON.stringify(result.errors))
const c = result.contracts['Watch.sol'].Watch
if(c.storageLayout.storage.map(x=>x.label+':'+x.slot).join()!=='balanceOf:0,nativeAddress:1,stateRoot:2,height:3') throw Error('Unexpected storage layout')
fs.writeFileSync(path.join(out,'watch.hex'),c.evm.deployedBytecode.object)
const genesis = JSON.parse(fs.readFileSync('../../networks/genesis.json'))
fs.writeFileSync(path.join(out,'voting.bin'),Buffer.concat(genesis.validator_roster.map(x=>Buffer.from(x.vote,'hex'))))
esbuild.buildSync({entryPoints:['server.mjs'],bundle:true,platform:'node',target:'node18',format:'cjs',outfile:path.join(out,'server.cjs')})
