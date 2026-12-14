// Offline candidate. No wallet, RPC, deployment or signing path.
// Compile a dedicated verifier for one independently approved roster.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { keccak256 } from 'ethers'
import solc from 'solc'
import { keyDigests } from '../../../../evm/epoch-certificate.mjs'
import { createRequire } from 'node:module'
const require=createRequire(import.meta.url)
const read=name=>readFileSync(name.startsWith('@')?require.resolve(name):new URL('../'+name,import.meta.url),'utf8')

export function sources(keys,pin){
  const {committee,roster}=keyDigests(keys,12)
  assert.equal(pin.committee,committee)
  assert.equal(pin.roster,roster)
  assert(Number.isSafeInteger(pin.first)&&pin.first>4)
  const ml=[],slh=[]
  const word=bytes=>'0x'+Buffer.from(bytes).toString('hex')
  for(let i=0;i<12;i++){
    const k=keys.category.subarray(i*2656,(i+1)*2656)
    const l=keys.legacy.subarray(i*1953+1,(i+1)*1953)
    ml.push('if(seat=='+i+')return category5?bytes32('+keccak256(k.subarray(0,2592))+'):bytes32('+keccak256(l)+');')
    slh.push('if(seat=='+i+')return ('+word(k.subarray(2592,2624))+','+word(k.subarray(2624))+');')
  }
  const library='// SPDX-License-Identifier: MIT\npragma solidity 0.8.30;\nlibrary EpochKeys {\n'+
    'function mlKey(uint8 seat,bool category5) internal pure returns(bytes32){\n'+ml.join('\n')+'\nrevert();}\n'+
    'function slhKey(uint8 seat) internal pure returns(bytes32,bytes32){\n'+slh.join('\n')+'\nrevert();}\n}\n'
  let code=read('ArqEvmBurnVerifier.sol')
  function replace(before,after,n=1){
    assert.equal(code.split(before).length,n+1,'Base verifier changed at '+before)
    code=code.replaceAll(before,after)
  }
  replace('MainnetKeys','EpochKeys',4)
  replace('contract ArqEvmBurnVerifier','contract ArqEpochBurnVerifier')
  replace('0x7baf5dd8f4a7b9cd8489f1d157a13a0589343a01cb5b0adf84208a219de8c19f','0x'+committee)
  replace('0xf14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a','0x'+roster)
  replace('uint8 legacy; uint8 category5;','uint16 legacy; uint16 category5;')
  replace('seat<4','seat<12',2)
  replace('wordLE(statement[81:89])>=4','wordLE(statement[81:89])>='+pin.first)
  replace('uint8 bit=uint8(1<<seat);','uint16 bit=uint16(1)<<seat;',2)
  replace('uint8 both;','uint16 both;')
  replace('three(','eight(',4)
  replace('eight(uint8 m)','eight(uint16 m)')
  replace('return m==7||m==11||m==13||m==14||m==15;',[
    'if(m>=4096)return false;',
    'for(uint256 i;i<8;++i){if(m==0)return false;m &= m-1;}',
    'return true;'].join('\n        '))
  return {'ArqEpochBurnVerifier.sol':{content:code},'EpochKeys.sol':{content:library}}
}
export function compile(keys,pin){
  assert(solc.version().startsWith('0.8.30+'))
  const input={language:'Solidity',sources:sources(keys,pin),settings:{
    viaIR:true,optimizer:{enabled:true,runs:200},evmVersion:'cancun',
    outputSelection:{'*':{'*':['abi','evm.bytecode.object','evm.deployedBytecode.object']}}}}
  const result=JSON.parse(solc.compile(JSON.stringify(input),{import:name=>({contents:read(name)})}))
  assert.deepEqual(result.errors?.filter(x=>x.severity==='error')||[],[])
  for(const file of Object.values(result.contracts))for(const c of Object.values(file)){
    assert(c.evm.bytecode.object.length/2<=49152,'oversize creation code')
    assert(c.evm.deployedBytecode.object.length/2<=24576,'oversize runtime')
  }
  return result.contracts['ArqEpochBurnVerifier.sol'].ArqEpochBurnVerifier
}
