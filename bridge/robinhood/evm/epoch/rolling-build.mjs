import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import solc from 'solc'
const require=createRequire(import.meta.url)
const read=f=>readFileSync(f.startsWith('@')?require.resolve(f):new URL('../../'+f,import.meta.url),'utf8')
export const source='Gh0stRollingLockbox.sol'
export function compileRolling(fixtures=false){
 assert.match(solc.version(),/^0\.8\.30\+/)
 const files=[source,...(fixtures?['test/FastReserveCases.sol']:[])]
 const settings={viaIR:true,optimizer:{enabled:true,runs:200},evmVersion:'shanghai',
  outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object','evm.deployedBytecode.immutableReferences']}}}
 const result=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',settings,
  sources:Object.fromEntries(files.map(f=>[f,{content:read(f)}]))}),{import:f=>({contents:read(f)})}))
 assert.deepEqual((result.errors||[]).filter(e=>e.severity==='error').map(e=>e.formattedMessage),[])
 return result.contracts
}
