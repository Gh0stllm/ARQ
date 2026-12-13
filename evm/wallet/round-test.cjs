// Disposable browser round trip. Only read-only contract, head and route checks go online.
const assert=require('node:assert/strict')
const {chromium}=require('playwright-core')
const {Wallet,Interface,keccak256,solidityPackedKeccak256,toQuantity}=require('ethers')
const box='0xda369b5a2109441e9d74d9e909c65d0a661ee609',token='0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559'
const account=Wallet.createRandom(),who=account.address
const mapped='0x4152512d45564d2d30303031'+who.slice(2).toLowerCase()
const chain='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
const abi=new Interface(['function approve(address,uint256)','function deposit(uint256,bytes32)',
 'event Approval(address indexed owner,address indexed spender,uint256 value)',
 'event Deposited(uint256 indexed nonce,address indexed payer,bytes32 indexed arqRecipient,uint256 tokenAmount,uint128 units)',
 'event Advanced(bytes32 indexed burnId,address indexed recipient,uint128 units)','event Transfer(address indexed from,address indexed to,uint256 value)'])
const event=(address,name,values)=>({address,...abi.encodeEventLog(abi.getEvent(name),values)})
const one=10n**18n,units=999857051n
const hex=n=>'0x'+n.toString(16).padStart(64,'0')
const approval=hex(1),deposit=hex(2),payout=hex(3),proof='45'.repeat(32)
const id=solidityPackedKeccak256(['string','uint64','address','uint256'],['GH0ST_RH_DEPOSIT_V1',4663,box,12n]).slice(2)
const base={chain,success:true,asset:'wGH0ST',profile:'ARQ_CAT5_BLOCK_V1',seats:[0,1,2,3],fee_asset:'wGH0ST'}
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM})
 try{
 const page=await browser.newPage({viewport:{width:390,height:844}})
 page.setDefaultTimeout(40000)
 const stages=[]
 let staleReads=2,approved=false,credited=false,sent=false,raw,hash,burn
 await page.route('**/evm/**',async route=>{
  const req=route.request(),url=new URL(req.url()).pathname
  const ok=json=>route.fulfill({json})
  if(url==='/evm/credits/'+id+'.json')return ok({height:41001,tx:'aa',source:deposit,deposit_id:id,recipient:mapped.slice(2),units:'1000000000',proof})
  if(url==='/evm/blocks/41001'){
   credited=true
   return ok({...base,tx:'aa',recipient:mapped.slice(2),amount:'1000000000',proof_digest:proof,action:'wgh0st-deposit'})
  }
  if(url==='/evm/blocks/41002')return ok({...base,height:41002,root:proof,evm:{transaction:{from:who,to:'0x41525101000000000000000000000000000000fc',hash,input:'0x'+raw.slice(20,-130),value:'999863032000000000'}}})
  if(burn&&url==='/evm/transactions/'+burn)return ok({...base,height:41003,tx:burn,action:'wgh0st-burn',fee:'5981',amount:String(units),robinhood_escrow:box,robinhood_recipient:who,sender:mapped.slice(2)})
  if(burn&&url==='/evm/payouts/'+burn+'.json')return ok({recipient:who,units:String(units),hash:payout})
  if(req.method()!=='POST')return route.continue()
  const q=req.postDataJSON(),rpc=result=>ok({id:q.id,jsonrpc:'2.0',result})
  if(url==='/evm/rh'){
   if(q.method==='eth_getTransactionReceipt')return rpc({transactionHash:payout,status:'0x1',blockHash:hex(9),blockNumber:'0xa',logs:[
    event(box,'Advanced',['0x'+burn,who,units]),event(token,'Transfer',[box,who,units*10n**9n])]})
   if(q.method==='eth_getBlockByNumber')return rpc({hash:hex(9)})
  }else{
   if(q.method==='eth_getBalance')return rpc(toQuantity(credited&&!sent?one:0n))
   if(q.method==='eth_estimateGas')return rpc('0x21708')
   if(q.method==='arq_sendReturn'){
    assert(!sent&&credited)
    sent=true;raw=q.params[0];hash=keccak256(raw);stages.push('submit')
    const payload=Buffer.from(raw.slice(28,-130),'hex').toString()
    burn=require('node:crypto').createHash('sha3-256').update(Buffer.from(payload,'base64').subarray(1952)).digest('hex')
    return rpc(hash)
   }
   if(q.method==='eth_getTransactionReceipt')return rpc({transactionHash:hash,status:'0x1',blockHash:'0x'+proof,blockNumber:toQuantity(41002),gasUsed:'0x21708',effectiveGasPrice:'0x3b9aca00'})
  }
  assert.ok(['eth_call','eth_chainId','eth_getBlockByNumber','eth_getCode','eth_getTransactionCount','eth_blockNumber','arq_bridgeConfig','arq_accountPolicy'].includes(q.method))
  return route.continue()
 })
 await page.exposeFunction('mock',async(method,params)=>{
  if(['eth_accounts','eth_requestAccounts'].includes(method))return [who]
  if(method==='eth_getTransactionCount')return approved?'0x1':'0x0'
  if(method==='eth_getCode'&&params[0].toLowerCase()===box){
   const res=await page.request.post(process.argv[2]+'/evm/rh',{data:{jsonrpc:'2.0',id:1,method,params}})
   return (await res.json()).result
  }
  if(method==='eth_getCode')return '0x'
  if(method==='eth_call')return hex(params[0].data.startsWith('0xdd62ed3e')&&(!approved||staleReads-- > 0)?0n:one)
  if(method==='eth_estimateGas')return '0x12000'
  if(method==='eth_gasPrice')return '0x1312d00'
  if(method==='eth_blockNumber')return '0x20'
  if(method==='eth_sendTransaction'){
   const tx=params[0]
   assert.equal(tx.chainId,'0x1237')
   assert.equal(tx.from,who)
   assert.equal(tx.to.toLowerCase(),approved?box:token)
   assert.equal(tx.data,approved?abi.encodeFunctionData('deposit',[one,mapped]):abi.encodeFunctionData('approve',[box,one]))
   stages.push(approved?'deposit':'approve')
   return approved?deposit:approval
  }
  if(method==='eth_getTransactionReceipt'){
   const a=params[0]===approval;approved=true
   return {transactionHash:params[0],from:who,to:a?token:box,blockNumber:'0x10',blockHash:hex(8),status:'0x1',logs:a?[event(token,'Approval',[who,box,one])]:[
    event(token,'Transfer',[who,box,one]),event(box,'Deposited',[12n,who,mapped,one,10n**9n])]}
  }
  assert.equal(method,'eth_signTypedData_v4')
  assert(credited)
  const {domain,types,message}=JSON.parse(params[1])
  assert.equal(message.receiveGH0ST,'0.999857051');assert.equal(message.debitWGH0ST,'1.000000000')
  assert.equal(message.recipient,who.toLowerCase())
  stages.push('return')
  return account.signTypedData(domain,{ReturnToRobinhood:types.ReturnToRobinhood},message)
 })
 await page.addInitScript(()=>{
  let chain='0x1237'
  window.ethereum={isRabby:true,on(){},request:async({method,params})=>{
   if(method==='eth_chainId')return chain
   if(method==='wallet_switchEthereumChain'){chain=params[0].chainId;return}
   return window.mock(method,params)
  }}
 })
 await page.goto(process.argv[2]+'/evm/#fund')
 await page.click('#connect');await page.click('#trip summary')
 await page.fill('#fundAmount','0.000142949');await page.click('#round')
 assert.deepEqual(stages,[])
 await page.fill('#fundAmount','1');await page.click('#round')
 await page.waitForFunction(()=>!document.querySelector('#round').disabled)
 const status=await page.textContent('#status')
 console.log(stages,status)
 assert.deepEqual(stages,['approve','deposit','return','submit'])
 assert.ok(status.includes('0.999857051 GH0ST delivered to '+who))
 assert.equal(await page.evaluate(()=>localStorage.length),0)
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390)
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e.message.slice(0,350));process.exitCode=1})
