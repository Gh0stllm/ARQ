// Run with wallet pointing to a local GH0ST Wallet source tree.
const path=require('node:path'),assert=require('node:assert/strict')
const wallet=path.resolve(process.env.wallet)
const modules=path.join(wallet,'node_modules')
const build=require(path.join(modules,'esbuild'))
function load(entry){
 const api={}
 const bundle=build.buildSync({entryPoints:[entry],nodePaths:[modules],platform:'node',target:'node22',format:'cjs',bundle:true,write:false})
 new Function('module','require',bundle.outputFiles[0].text)(api,require)
 return api.exports
}
const r=load(path.join(__dirname,'../route.js'))
const {createReceivingKey,receivingAddress,signEnvelope}=load(path.join(wallet,'vendor/arq-native.mjs'))
const {chain,box,instantBox,instantRoster,token,abi,scale}=r
const release={first:501,roster:instantRoster,epoch:'ca'.repeat(32),generation:2}
const keyFile=createReceivingKey()
try{
 const addr='0x'+'55'.repeat(20),sender=receivingAddress(keyFile)
 const j={escrow:instantBox,out:true,arq:sender,addr,n:'1000000000',tx:'cc'.repeat(32),paid:'0x'+'dd'.repeat(32)}
 const ac={registered:true,nonce:'1',height:101,wrapped_balance:'9999999999',instant_balance:'1000005981',
    instant_escrow:instantBox.slice(2).toLowerCase()}
 assert.equal(r.routeAccount(ac,instantBox).wrapped_balance,'1000005981')
 assert.equal(r.routeAccount(ac,box).wrapped_balance,'9999999999')
 assert.throws(()=>r.routeAccount({...ac,instant_escrow:''},instantBox))
 for(const action of ['register','burn']){
  const {wire,id}=signEnvelope({keyFile,chain,sender,nonce:ac.nonce,expiry:'140',recipient:addr,
    amount:j.n,register:false,wrapped:{action,escrow:instantBox,returnWallet:addr}})
  const state={...ac,registered:action==='burn'}
  assert.equal(r.checkWire(wire,j,state),id)
  assert.throws(()=>r.checkWire(wire,{...j,escrow:box},state))
 }
 for(const patch of [{escrow:addr},{n:'10000000000001'},{arq:Buffer.from('ARQ-EVM-0001').toString('hex')+addr.slice(2)}])
  assert.throws(()=>r.escrowFor({...j,...patch}))
 const alias=r.evmAlias(addr)
 const evm={...j,evm:true,arq:alias}
 assert.equal(r.escrowFor(evm),instantBox)
 assert.equal(r.escrowFor({...evm,n:'10000000000000'}),instantBox)
 assert.equal(r.escrowFor({...evm,out:false,n:'100000000000000'}),instantBox)
 assert.throws(()=>r.escrowFor({...evm,out:false,n:'100000000000001'}))
 const data=abi.encodeFunctionData('deposit',[BigInt(j.n)*scale,'0x'+alias])
 assert.equal(r.checkDeposit({to:instantBox,data},{...evm,out:false}),'0x'+alias)
 for(const patch of [{arq:sender},{sender},{addr:'0x'+'44'.repeat(20)},{evm:false}])
  assert.throws(()=>r.escrowFor({...evm,...patch}))
 for(const owner of ['0x'+'00'.repeat(20),'0x41525101'+'00'.repeat(15)+'fc',instantBox,box])
  assert.throws(()=>r.evmAlias(owner))
 const a={chain,height:501,tx:j.tx,asset:'wGH0ST',success:true,profile:'ARQ_CAT5_BLOCK_V1',validator_count:12,quorum:8,
  roster:instantRoster,seats:[4,5,6,7,8,9,10,11],robinhood_escrow:instantBox,action:'wgh0st-burn',
  fee_asset:'wGH0ST',sender,amount:j.n,robinhood_recipient:addr}
 r.verifyARQ(a,j,false,release)
 assert.throws(()=>r.verifyARQ(a,j))
 for(const patch of [{seats:[0,1,2,3,4,5,6,6]},{roster:'ff'.repeat(32)},{quorum:7},{seats:[0,1,2]},{robinhood_escrow:box}])
  assert.throws(()=>r.verifyARQ({...a,...patch},j,false,release))
 const event=(address,name,args)=>({address,...abi.encodeEventLog(abi.getEvent(name),args)})
 const n=BigInt(j.n)
 const moved=event(token,'Transfer',[instantBox,addr,n*scale])
 const paid=event(instantBox,'Released',['0x'+j.tx,addr,n*scale,n])
 const receipt={transactionHash:j.paid,status:1,logs:[moved,paid]}
 r.verifyRH(receipt,j)
 for(const logs of [[moved],[paid],[paid,paid,moved],[moved,event(instantBox,'Advanced',['0x'+j.tx,addr,n])]])
  assert.throws(()=>r.verifyRH({...receipt,logs},j))
 assert.throws(()=>r.verifyRH(receipt,{...j,escrow:box}))
 console.log('PASS wallet signatures, independent balances, escrow, alias, committee, amount and payout checks')
}finally{keyFile.fill(0)}

// A published activation, never a route query, controls new requests.
const oldHead={chain,height:500,profile:'ARQ_CAT5_BLOCK_V1',votes:4,seats:[0,1,2,3]}
const nextHead={...oldHead,height:501,votes:8,seats:[4,5,6,7,8,9,10,11],
 validator_count:12,quorum:8,roster:instantRoster}
r.checkHead(oldHead,null)
r.checkHead(nextHead,release)
assert.throws(()=>r.checkHead(nextHead,null))
assert.throws(()=>r.checkHead(oldHead,release))
for(const patch of [{chain:'00'.repeat(32)},{height:500},{votes:7},{quorum:7},{seats:[4,4,6,7,8,9,10,11]}]){
 assert.throws(()=>r.checkHead({...nextHead,...patch},release))
}
assert.equal(r.depositRoute(null),box)
assert.equal(r.depositRoute(release),instantBox)
r.verifyBinding(release,501n,BigInt('0x'+release.epoch),2n)
for(const vals of [[500n,BigInt('0x'+release.epoch),2n],[501n,0n,2n],[501n,BigInt('0x'+release.epoch),3n]]){
 assert.throws(()=>r.verifyBinding(release,...vals))
}
const main={...release,first:79125,epoch:'a7511138cc2c2fd969408546a3271d9d5928961f42bc75b0433dd17f7c0fdf15'}
const original={id:'prior',arq:'11'.repeat(32),out:false,n:'1000'}
const upgraded={...original,id:'next',escrow:instantBox}
assert.throws(()=>r.validateNewJob(original,null))
assert.throws(()=>r.validateNewJob(upgraded,release))
assert.equal(r.validateNewJob(upgraded,main),instantBox)
assert.throws(()=>r.validateNewJob(original,main))
assert.throws(()=>r.validateNewJob(upgraded,null))
assert.throws(()=>r.validateNewJob(original,release))
assert.throws(()=>r.validateNewJob({...original,out:true},release))
assert.throws(()=>r.validateNewJob({...original,out:true},null))
const memory=new Map()
const storage={getItem:k=>memory.get(k)}
for(const b of [instantBox,box])memory.set(r.routeContext(b).storeKey,JSON.stringify([original,upgraded]))
assert.deepEqual(r.historyFor(storage,box),[original])
assert.deepEqual(r.historyFor(storage,instantBox),[upgraded])
console.log('PASS independent transfer histories, successor binding, stale and cross-epoch rejects')

assert.equal(r.checkReceiptRoster(oldHead,release),false)
assert.equal(r.checkReceiptRoster(nextHead,release),true)
assert.throws(()=>r.checkReceiptRoster({...oldHead,height:501},release))
assert.throws(()=>r.checkReceiptRoster({...nextHead,height:500},release))
assert(r.checkReceiptRoster({...nextHead,votes:11},release))
assert.throws(()=>r.checkReceiptRoster({...nextHead,votes:13},release))
assert.throws(()=>r.checkReceiptRoster({...nextHead,votes:11,seats:nextHead.seats.slice(1)},release))
assert.throws(()=>r.checkReceiptRoster({...oldHead,seats:[1,1,2,3]},release))
console.log('PASS historical and successor receipt checks on either side of activation')

for(const invalid of [undefined,null,release,{...main,first:79126},{...main,epoch:'ab'.repeat(32)},{...main,generation:1}])
 assert.throws(()=>r.publicBridge(invalid))
assert.equal(r.publicBridge(main).box,instantBox)
console.log('PASS public bridge refuses legacy, unbound and stale releases')
