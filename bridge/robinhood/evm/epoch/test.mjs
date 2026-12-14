// Local in-memory EVM only. Enumerate the complete 12-bit mask space.
import {sources,compile} from './build.mjs'
import {keyDigests} from '../../../../evm/epoch-certificate.mjs'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import solc from 'solc'
import ganache from 'ganache'
import {BrowserProvider,ContractFactory} from 'ethers'
const keys={legacy:Buffer.concat(Array.from({length:12},()=>Buffer.concat([Buffer.of(1),randomBytes(1952)]))),
            category:randomBytes(12*2656)}
const pin={...keyDigests(keys,12),first:1000}
assert.throws(()=>sources(keys,{...pin,committee:'00'.repeat(32)}))
assert.throws(()=>sources(keys,{...pin,first:4}))
const src=sources(keys,pin)['ArqEpochBurnVerifier.sol'].content
const fn=src.slice(src.indexOf('function eight('),src.indexOf('function certified('))
assert(fn.includes('m &= m-1'))
const content='pragma solidity 0.8.30; contract Masks { '+fn+
  ' function group(uint16 start) external pure returns(uint256 bits){'+
  'for(uint256 j;j<256;++j) if(eight(uint16(start+j)))bits |= uint256(1)<<j; } }'
const config={language:'Solidity',sources:{'Masks.sol':{content}},settings:{
 optimizer:{enabled:true},evmVersion:'shanghai',outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}}
const r=JSON.parse(solc.compile(JSON.stringify(config)))
const mask=r.contracts['Masks.sol'].Masks
const simulator=ganache.provider({logging:{quiet:true},chain:{chainId:31337},wallet:{totalAccounts:1}})
try{
 const provider=new BrowserProvider(simulator)
 const test=await new ContractFactory(mask.abi,'0x'+mask.evm.bytecode.object,await provider.getSigner()).deploy()
 await test.waitForDeployment()
 let count=0
 for(let i=0;i<4096;i+=256){
   const bits=await test.group(i)
   for(let j=0;j<256;j++){
     const wanted=(i+j).toString(2).replaceAll('0','').length>=8
     assert.equal(Boolean(bits&(1n<<BigInt(j))),wanted)
     if(wanted)count++
   }
 }
 assert.equal(count,794)
 assert.equal(await test.group(4096),0n)
 console.log('4096 masks checked, 794 qualify. Invalid high bits rejected.')
}finally{await simulator.disconnect()}
const candidate=compile(keys,pin)
console.log('Verifier compiled. Creation bytes',candidate.evm.bytecode.object.length/2)
