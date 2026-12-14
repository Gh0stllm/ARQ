// Read-only comparison. Run against an immutable copy of a recent observer
// snapshot. The result cannot be used as an activation or signing request.
import {execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {resolve,join} from 'node:path'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {original} from '../../evm/epoch-certificate.mjs'
import {rosterCommitment} from '../../bridge/robinhood/evm/epoch/instant.mjs'
const {ethers:e}=createRequire(new URL('../../bridge/robinhood/package.json',import.meta.url))('ethers')
const old='0xda369b5a2109441e9d74d9e909c65d0a661ee609'
const next='0x06749a7162b0de81ff6d28466b6f58428778a01a'
const verifier='0xbf4ab519b1ad966305100921c4b2fc5e72b0dae9'
const token='0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'
const pins=JSON.parse(readFileSync(new URL('./standby-roster.json',import.meta.url)))
const scale=1000000000n

export function reconcile(state,box){
  assert.equal(box.balance,box.available+box.reserve,'unexpected legacy balance')
  assert(box.available+box.outstanding<=box.FAST_CAP,'reserve exceeds cap')
  assert.equal(box.depositNonce,state.deposits,'deposit count differs')
  assert.equal(state.supply,state.spendable+state.fees,'incorrect supply')
  assert.equal(box.reserve,box.outstanding+state.supply*scale,'unmatched burn, deposit or advance')
  return state.spendable===0n && state.balances===0n
}

function observer(directory,cert){
  const anchor=JSON.parse(execFileSync(process.execPath,[
    fileURLToPath(new URL('./anchor.mjs',import.meta.url)),join(directory,'snapshot'),cert]))
  const binary=fileURLToPath(new URL('../../target/release/arq-local-validator',import.meta.url))
  const line=execFileSync(binary,['reserve-totals',directory],{encoding:'utf8'}).trim()
  const row=/^height=(\d+) root=([a-f0-9]{64}) supply=(\d+) fees=(\d+) spendable=(\d+) balances=(\d+) deposits=(\d+)$/.exec(line)
  assert(row && Number(row[1])===anchor.height && row[2]===anchor.root,'unverified snapshot')
  const [supply,fees,spendable,balances,deposits]=row.slice(3).map(BigInt)
  return {...anchor,supply,fees,spendable,balances,deposits}
}
async function inspect(directory,cert){
  const arq=observer(directory,cert)
  const rpc=new e.JsonRpcProvider('https://rpc.mainnet.chain.robinhood.com',4663,
      {staticNetwork:true,cacheTimeout:-1,batchMaxCount:1})
  try{
    assert.equal(BigInt(await rpc.send('eth_chainId',[])),4663n)
    const blockTag=await rpc.getBlockNumber()
    const at=await rpc.getBlock(blockTag)
    assert(at?.hash,'unavailable Robinhood header')
    async function fields(addr,types){
      const methods=Object.keys(types)
      const c=new e.Contract(addr,methods.map(m=>'function '+m+'() view returns('+types[m]+')'),rpc)
      return Object.fromEntries(await Promise.all(methods.map(async m=>[m,await c[m]({blockTag})])))
    }
    const erc=new e.Contract(token,['function balanceOf(address) view returns(uint256)'],rpc)
    const shared={TOKEN:'address',verifier:'address',reserve:'uint256',depositNonce:'uint256'}
    const [legacy,instant,v,balance,newBalance]=await Promise.all([
      fields(old,{...shared,available:'uint256',outstanding:'uint256',FAST_CAP:'uint256'}),
      fields(next,{...shared,paused:'bool',generation:'uint64'}),
      fields(verifier,{first:'uint64',epoch:'bytes32',rosterCommitment:'bytes32',escrow:'address'}),
      erc.balanceOf(old,{blockTag}),erc.balanceOf(next,{blockTag})])
    assert.equal(legacy.TOKEN.toLowerCase(),token)
    assert.equal(instant.TOKEN.toLowerCase(),token)
    assert.equal(instant.verifier.toLowerCase(),verifier)
    assert.equal(v.escrow.toLowerCase(),next)
    assert.equal(v.rosterCommitment,rosterCommitment(pins))
    const code=await rpc.getCode(legacy.verifier,blockTag)
    assert(code.includes(original.roster)&&code.includes(original.committee),'wrong legacy verifier')
    assert.equal((await rpc.getBlock(blockTag))?.hash,at.hash,'Robinhood block changed')
    const empty=reconcile(arq,{...legacy,balance})
    console.log(JSON.stringify({arq,robinhood:{blockTag,hash:at.hash,
      advancesWei:legacy.outstanding,backingWei:legacy.reserve,availableWei:legacy.available,
      deposits:legacy.depositNonce},noLegacyUserBalance:empty,
      successor:{paused:instant.paused,first:v.first,epoch:v.epoch,generation:instant.generation,
        deposits:instant.depositNonce,balanceWei:newBalance,reserveWei:instant.reserve},
      activationApproved:false},(_,v)=>typeof v==='bigint'?String(v):v))
    if(!empty)process.exitCode=2
  }finally{rpc.destroy()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  assert.equal(process.argv.length,4,'bridge-audit.mjs OBSERVER_COPY CERTIFICATE')
  await inspect(...process.argv.slice(2))
}
