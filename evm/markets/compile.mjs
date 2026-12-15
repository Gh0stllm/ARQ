import solc from 'solc'
import {readFileSync} from 'node:fs'
import {Interface,keccak256} from 'ethers'
if(!solc.version().startsWith('0.8.30+'))throw Error('Wrong solc')
const source=readFileSync(new URL('Markets.sol',import.meta.url),'utf8')
const out=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{'Markets.sol':{content:source}},
 settings:{viaIR:true,optimizer:{enabled:true,runs:100},evmVersion:'shanghai',
 outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}})))
for(const message of out.errors||[])if(message.severity==='error')throw Error(message.formattedMessage)
function load(name){
 const entry=out.contracts['Markets.sol'][name],code='0x'+entry.evm.bytecode.object,runtime='0x'+entry.evm.deployedBytecode.object
 return {abi:new Interface(entry.abi),code,runtime,hash:keccak256(runtime)}
}
export const factory=load('Launchpad'),market=load('Market')
export {funded} from './compile-funded.mjs'
