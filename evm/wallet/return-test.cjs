// Ephemeral Chromium, no extension. Never forward a signing method to an RPC.
const { chromium } = require('playwright-core')
const {getAddress,Interface} = require('ethers')
const assert=require('node:assert/strict')
const {Wallet,keccak256}=require('ethers')
const ephemeral=Wallet.createRandom()
const who=ephemeral.address
const box='0xda369b5a2109441e9d74d9e909c65d0a661ee609'
const rh='https://rpc.mainnet.chain.robinhood.com'
const arq='https://rpc.arq.fyi'
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM})
 try{
 const page=await browser.newPage()
 page.on('console',msg=>{if(msg.type()==='error')console.log(msg.text().slice(0,370))})
 page.on('requestfailed',r=>console.log(r.url(),r.failure()?.errorText))
 page.on('pageerror',e=>console.log(e.message.slice(0,160)))
 page.on('response',r=>{if(r.status()>=400)console.log(r.url(),r.status())})
 page.setDefaultTimeout(24000)
 const requests=[]
 // Fixture account state stays independent of real funds and prior runs.
 let writes=0,failures=0,raw,simulatedHash
 await page.route('**/evm/rpc*',route=>{
  const primary=new URL(route.request().url()).pathname==='/evm/rpc'
  const q=route.request().postDataJSON()
  if(q.method==='arq_sendReturn'){
   writes++
   raw=q.params[0]
   simulatedHash=keccak256(raw)
   return route.abort('timedout')
  }
  if(primary){failures++;return route.abort('timedout')}
  if(q.method==='eth_getTransactionReceipt'&&simulatedHash)return route.fulfill({json:{jsonrpc:'2.0',id:q.id,result:{status:'0x0',blockNumber:'0x1'}}})
  const result={arq_bridgeConfig:{bridgePaused:false,returnV1:true,typedReturn:true,busy:false},eth_getBalance:'0x'+(10n**18n).toString(16),eth_getTransactionCount:'0x2',eth_estimateGas:'0x21708'}[q.method]
  return result ? route.fulfill({json:{jsonrpc:'2.0',id:q.id,result}}) : route.continue()
 })
 await page.exposeFunction('testProvider',async (id,method,params)=>{
  if(method==='eth_requestAccounts'||method==='eth_accounts')return [who]
  if(method==='eth_signTypedData_v4'){
   assert.equal(params[0],who)
   const typed=JSON.parse(params[1])
   requests.push(typed)
   return ephemeral.signTypedData(typed.domain,{ReturnToRobinhood:typed.types.ReturnToRobinhood},typed.message)
  }
  assert.notEqual(method,'eth_sendTransaction')
  if(method==='eth_getTransactionCount'&&id==='0x41525101')return '0x2'
  assert.ok(['eth_chainId','eth_getCode','eth_getBlockByNumber','eth_call','eth_getTransactionCount','eth_estimateGas','eth_gasPrice'].includes(method))
  const r=await page.request.post(id==='0x1237'?rh:arq,{data:{method,params,id:1,jsonrpc:'2.0'}})
  const j=await r.json()
  assert.ok(!j.error,j.error?.message)
  return j.result
 })
 await page.addInitScript(()=>{
  let chain='0x41525101'
  window.ethereum={isRabby:true,on(){},async request({method,params}){
   if(method==='wallet_switchEthereumChain'){chain=params[0].chainId;return}
   return window.testProvider(chain,method,params)
  }}
 })
 const origin=process.argv[2]
 await page.goto(origin+'/evm/#return')
 try {
 await page.click('#connect')
 await page.click('#max')
 await page.waitForFunction(()=>!document.querySelector('#max').disabled)
 const n=await page.inputValue('#receive')
 assert.equal(n,'0.999857051')
 await page.click('#withdraw')
 await page.waitForFunction(()=>!document.querySelector('#withdraw').disabled)
 assert.equal(requests.length,1)
 assert.ok(failures>=1)
 assert.equal(writes,1)
 assert.equal(await page.evaluate(addr=>localStorage.getItem('arq.return.v1.'+addr),who),simulatedHash)
 const {domain,message,primaryType}=requests[0]
 assert.equal(Number(domain.chainId),1095913729)
 assert.equal(primaryType,'ReturnToRobinhood')
 assert.equal(message.receiveGH0ST,'0.999857051')
 assert.equal(message.debitWGH0ST,'1.000000000')
 assert.equal(message.feeWGH0ST,'0.000142949')
 assert.equal(Number(message.destinationChainId),4663)
 const {getBytes}=require('ethers')
 assert.equal(getBytes(raw).length,7322)
 assert.equal(raw.slice(0,4),'0x7e')
 const tx={chainId:'0x41525101',from:message.recipient,to:domain.verifyingContract,nonce:message.nonce,
   gas:message.gasLimit,gasPrice:message.gasPriceWei,value:'999863032000000000',data:'0x'+raw.slice(20,-130)}
 assert.equal(message.callHash,keccak256(tx.data))
 assert.equal(BigInt('0x'+raw.slice(4,20)),BigInt(message.validThroughBlock))
 assert.equal(tx.chainId,'0x41525101')
 assert.equal(getAddress(tx.from),who)
 assert.equal(tx.to.toLowerCase(),'0x41525101000000000000000000000000000000fc')
 assert.equal(BigInt(tx.nonce),2n)
 assert.equal(BigInt(tx.gas),136968n)
 assert.equal(BigInt(tx.gasPrice),1000000000n)
 assert.equal(BigInt(tx.value),999863032000000000n)
 const data=Buffer.from(getBytes(tx.data)).toString('ascii')
 assert.equal(data.length,7248)
 assert.equal(data.slice(0,4),'ARQ1')
 const wire=Buffer.from(data.slice(4),'base64').subarray(1952)
 assert.equal(wire.length,3481)
 assert.equal(wire.subarray(46,66).toString('hex'),who.slice(2).toLowerCase())
 assert.equal(wire.readBigUInt64LE(66),2n)
 assert.equal(wire.subarray(115,135).toString('hex'),box.slice(2))
 assert.equal(wire.subarray(135,155).toString('hex'),who.slice(2).toLowerCase())
 assert.equal(wire.readBigUInt64LE(155),999857051n)
 const {inspect}=await import('./check-return.mjs')
 assert.equal(inspect(tx).units,999857051n)
 assert.equal(inspect({...tx,gas:'0x3228c'}).limit,205452n)
 for(const change of [{nonce:'0x3'},{value:'0x1'},{gas:'0x21709'},{gasPrice:'0x1'},{chainId:'0x1237'},{from:box},{to:box},{extra:0},{data:tx.data.slice(0,-10)+'0000000000'}]){
  assert.throws(()=>inspect({...tx,...change}))
 }
 console.log('Typed return passed with disposable signer. Primary outage and uncertain write did not trigger rebroadcast.')
 // Reload with only a public transaction hash. No wallet method may submit a second time.
 const burn=require('node:crypto').createHash('sha3-256').update(wire).digest('hex')
 const hash=simulatedHash,paid='0x'+'22'.repeat(32),root='33'.repeat(32),rhRoot='0x'+'44'.repeat(32)
 const chain=wire.subarray(2,34).toString('hex')
 const native={height:60002,chain,tx:burn,success:true,action:'wgh0st-burn',profile:'ARQ_CAT5_BLOCK_V1',seats:[0,1,2],asset:'wGH0ST',fee_asset:'wGH0ST',fee:'5981',amount:'999857051',robinhood_escrow:box,robinhood_recipient:who,sender:wire.subarray(34,66).toString('hex')}
 const record={chain,root,evm:{transaction:{...tx,hash,input:tx.data}},height:60001,profile:native.profile,seats:native.seats}
 const token='0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'
 const abi=new Interface(['event Advanced(bytes32 indexed burnId,address indexed recipient,uint128 units)','event Transfer(address indexed from,address indexed to,uint256 value)'])
 const event=(address,name,values)=>({address,...abi.encodeEventLog(abi.getEvent(name),values)})
 const logs=[event(box,'Advanced',['0x'+burn,who,999857051n]),event(token,'Transfer',[box,who,999857051000000000n])]
 await page.route('**/evm/**',route=>{
   const p=route.request(),path=new URL(p.url()).pathname
   const ok=json=>route.fulfill({json})
   if(path==='/evm/blocks/60001')return ok(record)
   if(path==='/evm/transactions/'+burn)return ok(native)
   if(path==='/evm/payouts/'+burn+'.json')return ok({recipient:who,units:native.amount,hash:paid})
   if(p.method()==='POST'){
    const q=p.postDataJSON(),rpc=result=>ok({id:q.id,result,jsonrpc:'2.0'})
    if(path==='/evm/rh'){
      if(q.method==='eth_chainId')return rpc('0x1237')
      if(q.method==='eth_getTransactionReceipt')return rpc({transactionHash:paid,status:'0x1',logs,blockHash:rhRoot,blockNumber:'0xa'})
      if(q.method==='eth_getBlockByNumber')return rpc({hash:rhRoot})
    }else if(q.method==='eth_getTransactionReceipt')return rpc({transactionHash:hash,status:'0x1',blockNumber:'0xea61',blockHash:'0x'+root,gasUsed:tx.gas,effectiveGasPrice:tx.gasPrice})
   }
   return route.fallback()
 })
 await page.evaluate(([addr,id])=>localStorage.setItem('arq.return.v1.'+addr,id),[who,hash])
 logs[1]=event(token,'Transfer',[box,who,1n])
 await page.reload()
 await page.click('#connect')
 await page.waitForFunction(()=>document.getElementById('status').textContent.includes('mismatch'))
 logs[1]=event(token,'Transfer',[box,who,999857051000000000n])
 await page.click('#resume')
 await page.waitForFunction(()=>document.getElementById('status').textContent.includes('delivered'))
 assert.equal(requests.length,1)
 assert.equal(writes,1)
 assert.equal(await page.evaluate(()=>localStorage.length),0)
 console.log('Simulated payout recovery passed, including rejection of incorrect credit.')
 } catch(error){console.log('Simulation stopped:',await page.textContent('#status'));throw error}
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e.message.slice(0,350));process.exitCode=1})
