import {readFileSync} from 'node:fs'
import solc from 'solc'
import {Interface,keccak256} from 'ethers'
if(!solc.version().startsWith('0.8.30+'))throw Error('Wrong solc')
const content=readFileSync(new URL('FundedLuma.sol',import.meta.url),'utf8')
const result=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{'FundedLuma.sol':{content}},
 settings:{viaIR:true,optimizer:{enabled:true,runs:100},evmVersion:'shanghai',
 outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}})))
for(const m of result.errors||[])if(m.severity==='error')throw Error(m.formattedMessage)
const entry=result.contracts['FundedLuma.sol'].FundedLuma
const runtime='0x'+entry.evm.deployedBytecode.object
export const funded={abi:new Interface(entry.abi),code:'0x'+entry.evm.bytecode.object,runtime,hash:keccak256(runtime)}
