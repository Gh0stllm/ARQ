// Read-only. A sample height sizes the verifier. This cannot enroll a roster,
// authorize an operator, send ETH, transfer tokens or produce a signed request.
import {readFileSync as read} from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {ethers} from 'ethers'
import {compile} from './build.mjs'
import {original} from '../../../../evm/epoch-certificate.mjs'

const [one,two]=process.argv.slice(2)
const pins=JSON.parse(read(new URL('../../../../ops/failover/standby-roster.json',import.meta.url)))
assert.equal(pins.first,null)
const old=[read(new URL('../../../burn-verifier/src/voting-roster.bin',import.meta.url))]
const strong=[read(new URL('../../../../bin/arq-local-validator/src/mainnet/category5-roster.bin',import.meta.url))]
for(const [i,file] of [one,two].entries()){
 const raw=read(file)
 assert.equal(createHash('sha256').update(raw).digest('hex'),pins.publicExportSha256[i])
 assert.equal(raw.length,26248)
 for(let p=0;p<raw.length;p+=6562){
   old.push(raw.subarray(p,p+1953))
   strong.push(raw.subarray(p+3906,p+6562))
 }
}
const candidate=compile({legacy:Buffer.concat(old),category:Buffer.concat(strong)},{...pins,first:1000000})
const endpoint='https://rpc.mainnet.chain.robinhood.com'
const provider=new ethers.JsonRpcProvider(endpoint,4663,{staticNetwork:true,cacheTimeout:-1,batchMaxCount:1})
try{
 assert.equal(BigInt(await provider.send('eth_chainId',[])),4663n)
 const blockTag=await provider.getBlockNumber()
 const methods=['reserve','available','outstanding','FAST_CAP']
 const box=new ethers.Contract('0xda369b5a2109441e9d74d9e909c65d0a661ee609',
    [...methods.map(m=>'function '+m+'() view returns(uint256)'),
    ...['TOKEN','treasury','verifier'].map(m=>'function '+m+'() view returns(address)'),
    'function withdrawLiquidity(uint256)'],provider)
 const [reserve,available,outstanding,cap,token,from,verifier]=await Promise.all(
   [...methods,'TOKEN','treasury','verifier'].map(m=>box[m]({blockTag})))
 assert.equal(token.toLowerCase(),'0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559')
 const code=await provider.getCode(verifier,blockTag)
 assert(code.includes(original.roster)&&code.includes(original.committee))
 const balance=await new ethers.Contract(token,['function balanceOf(address) view returns(uint256)'],provider).balanceOf(box.target,{blockTag})
 assert.equal(balance,available+reserve)
 assert(available+outstanding<=cap)
 const sample=ethers.parseEther('10')
 assert(available>=sample)
 const gasPrice=BigInt(await provider.send('eth_gasPrice',[]))
 const eth=await provider.getBalance(from,blockTag)
 console.log(JSON.stringify({blockTag,available:ethers.formatEther(available),outstanding:ethers.formatEther(outstanding),
     backing:ethers.formatEther(reserve),treasuryETH:ethers.formatEther(eth),gasPrice:gasPrice.toString()}))
 const gas=await provider.estimateGas({from,to:box.target,data:box.interface.encodeFunctionData('withdrawLiquidity',[sample])})
 const deploy=await provider.estimateGas({from,data:'0x'+candidate.evm.bytecode.object})
 console.log(JSON.stringify({moveGas:String(gas),exampleVerifierGas:String(deploy),combinedSampleETH:ethers.formatEther((gas+deploy)*gasPrice)}))
}finally{provider.destroy()}
