// Read-only. Create one unsigned, zero-value deployment for manual review.
// The exact nonce, guardian, signers, fee ceiling and inactive state are pinned.
import {readFileSync as read,writeFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {createPublicKey,verify} from 'node:crypto'
import assert from 'node:assert/strict'
import {ethers as e} from 'ethers'
import solc from 'solc'
import {rosterCommitment} from './instant.mjs'
import {chain} from '../../../../evm/epoch-certificate.mjs'
const [proofs,account,out]=process.argv.slice(2)
const from=e.getAddress(account)
const require=createRequire(import.meta.url)
const {challenge,seats}=JSON.parse(read(proofs))
assert.equal(seats.length,12)
assert.match(challenge,/^[0-9a-f]{64}$/)
const members=seats.map(({seat,public:pub,proof},i)=>{
  assert.equal(i,seat)
  assert.match(pub,/^04[0-9a-f]{128}$/)
  const key=createPublicKey({type:'spki',format:'der',key:Buffer.from('3056301006072a8648ce3d020106052b8104000a034200'+pub,'hex')})
  assert(verify('sha256',Buffer.from('ARQ_INSTANT_POSSESSION_V1/'+i+'/'+challenge),key,Buffer.from(proof,'base64')))
  return e.computeAddress('0x'+pub)
})
assert.equal(new Set(members).size,12)
assert(!members.includes(from))
const pin=JSON.parse(read(new URL('../../../../ops/failover/standby-roster.json',import.meta.url)))
assert(pin.chain===chain && pin.quorum===8 && pin.seats===12 && pin.first===null && pin.status==='inactive')
const commitment=rosterCommitment(pin)
const file='Gh0stInstantLockbox.sol'
const load=f=>read(f.startsWith('@')?require.resolve(f):new URL('../../'+f,import.meta.url),'utf8')
assert(solc.version().startsWith('0.8.30+'))
const result=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{[file]:{content:load(file)}},
  settings:{viaIR:true,optimizer:{enabled:true,runs:200},evmVersion:'shanghai',
  outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}}),{import:f=>({contents:load(f)})}))
assert.deepEqual((result.errors||[]).filter(x=>x.severity==='error'),[])
const code=result.contracts[file].Gh0stInstantLockbox
const u=10n**18n
const {data}=await new e.ContractFactory(code.abi,code.evm.bytecode.object).getDeployTransaction(
  members,commitment,0,from,10n*u,u,2n*u)
console.log('12 public possession proofs verified. Disabled contract creation hash',e.keccak256(data))
const rpc=new e.JsonRpcProvider('https://rpc.mainnet.chain.robinhood.com',4663,{staticNetwork:true,cacheTimeout:-1,batchMaxCount:1})
try{
  assert.equal(BigInt(await rpc.send('eth_chainId',[])),4663n)
  const blockTag=await rpc.getBlockNumber()
  const old=new e.Contract('0xda369b5a2109441e9d74d9e909c65d0a661ee609',
    ['function treasury() view returns(address)','function TOKEN() view returns(address)'],rpc)
  assert.equal(await old.treasury({blockTag}),from)
  assert.equal((await old.TOKEN({blockTag})).toLowerCase(),'0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559')
  const nonce=await rpc.getTransactionCount(from,'latest')
  assert.equal(nonce,await rpc.getTransactionCount(from,'pending'))
  const expectedContract=e.getCreateAddress({from,nonce})
  assert.equal(await rpc.getCode(expectedContract),'0x')
  assert.equal(await rpc.getCode(from),'0x')
  const price=BigInt(await rpc.send('eth_gasPrice',[]))
  const estimate=await rpc.estimateGas({from,data,value:0n})
  const cap=e.parseEther('0.00007')
  const gas=(estimate*110n+99n)/100n
  const maxFee=cap/gas
  const balance=await rpc.getBalance(from)
  assert(price<=maxFee && balance>=gas*maxFee,'fee ceiling or balance exceeded')
  const q=e.toQuantity
  const transaction={chainId:q(4663),from,nonce:q(nonce),value:'0x0',data,gas:q(gas),
     maxFeePerGas:q(maxFee),maxPriorityFeePerGas:'0x0',type:'0x2'}
  const draft={stage:'instant',purpose:'Deploy paused GH0ST escrow',from,nonce,blockTag,
    expectedContract,commitment,members,initCodeKeccak256:e.keccak256(data),
    walletETH:e.formatEther(balance),estimatedDeploymentETH:e.formatEther(estimate*price),
    maximumDeploymentETH:e.formatEther(gas*maxFee),transaction}
  writeFileSync(out,JSON.stringify(draft),{mode:0o600,flag:'wx'})
  console.log({blockTag,nonce,expectedContract,estimate,price,estimateETH:draft.estimatedDeploymentETH,maxETH:draft.maximumDeploymentETH})
}finally{rpc.destroy()}
