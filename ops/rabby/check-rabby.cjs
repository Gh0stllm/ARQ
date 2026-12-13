// Exercise Rabby's published service, with an empty in-memory chain list.
// No wallet data, browser profile, key or signing operation is used.
const {readFileSync}=require('node:fs')
const {createHash}=require('node:crypto')
const assert=require('node:assert/strict')
const {transformSync}=require('esbuild')
const {intToHex}=require('@ethereumjs/util')
const {customTestnetService:service}=load()
function load(){
  const source=readFileSync(process.argv[2])
  assert.equal(createHash('sha256').update(source).digest('hex'),
    '250278ea4771cd0b8774faa96a0194860ad1354dc14b287755c64295fbd59a4e')
  let chains=[]
  const http={async post(url,data,{timeout}){
    const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(data),signal:AbortSignal.timeout(timeout)})
    assert(r.ok)
    return {data:await r.json()}
  }}
  const imports={
    'viem':require('viem'),'viem/actions':require('viem/actions'),
    '@ethereumjs/util':{intToHex},'../utils/http':{http},
    './rpc':{hasCustomRPC:()=>false},
    '@/utils/chain':{findChain:({id})=>chains.find(v=>v.id===id),
      updateChainStore:({testnetList})=>{chains=testnetList}}
  }
  const out={exports:{}}
  const compiled=transformSync(source,{loader:'ts',format:'cjs',target:'node18'})
  new Function('module','require',compiled.code)(out,k=>imports[k]??{})
  return out.exports
}
async function check(){
  const rpcUrl='https://vmi3773799.contaboserver.net/rabby/rpc'
  const chain={id:4280913,name:'ARQ Watch',nativeTokenSymbol:'ARQ',rpcUrl}
  const mismatch=await service.add({...chain,id:chain.id+1})
  assert.equal(mismatch.error.key,'rpcUrl')
  const added=await service.add({...chain})
  assert.equal(added.hex,'0x415251',JSON.stringify(added.error))
  assert.equal(added.nativeTokenDecimals,18)
  assert.equal((await service.add({...chain})).error.status,'alreadyAdded')
  const native='609f60300bda14baf0c96fff51d7d5e6489a6ca86b8743ed9fd570b4068bbb73'
  const account=await (await fetch(new URL('/v1/accounts/'+native,rpcUrl))).json()
  assert.equal(account.address,native)
  const address='0x05652d176b2ecc9caf689cee1ea40ac424826f27'
  const tokenId='0x4152510000000000000000000000000000000001'
  const chainId=chain.id
  const bal=await service.getBalance({chainId,address})
  assert.equal(bal,BigInt(account.balance)*1000000000n)
  const info=await service.getTokenInfo({chainId,tokenId})
  assert.equal(info.symbol,'wGH0ST')
  assert.equal(info.decimals,9)
  assert.equal(await service.getBalance({chainId,address,tokenId}),BigInt(account.wrapped_balance))
  console.log('Rabby v0.94.20 network service accepted ARQ Watch and rejected mismatched and duplicate IDs.')
  console.log('ARQ and wGH0ST matched native public account at height',account.height)
}
check().catch(e=>{console.error(e.message.slice(0,520));process.exitCode=1})
