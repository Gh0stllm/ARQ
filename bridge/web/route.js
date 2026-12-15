import { getAddress, Interface, hexlify, solidityPackedKeccak256, formatUnits, parseUnits } from 'ethers'
import { sha3_256 } from '@noble/hashes/sha3.js'
export const chain='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
export const box=typeof ARQ_SUCCESSOR_ONLY!=="undefined"&&ARQ_SUCCESSOR_ONLY?null:getAddress('0xda369b5a2109441e9d74d9e909c65d0a661ee609')
export const token=getAddress('0x2eb2849cde7957b86d0dfd4b59e450a9f9d15559')
export const instantBox=getAddress('0x832702ba2a6f584dd1fbb8c6659b766fb192a348')
export const instantVerifier=getAddress('0x5c752de7693d448239cbd4c164872efe00dd7fa4')
export const instantRoster='8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6'
const aliasPrefix='4152512d45564d2d30303031'
export function evmAlias(owner){
 const address=wallet(owner).slice(2).toLowerCase()
 check(!/^0{40}$/.test(address)&&!/^415251010{30}f[c-f]$/.test(address),'Reserved EVM address.')
 return aliasPrefix+address
}
export function escrowFor(j){
 const address=j.escrow===undefined?box:j.escrow
 check(address===instantBox||(box!==null&&address===box),'Unknown escrow.')
 if(address===instantBox){
  const id=j.arq??j.sender
  check(valid(id),'Invalid ARQ account.')
  if(id.startsWith(aliasPrefix)){
   check(j.evm===true&&id===evmAlias(j.addr)&&(!j.sender||j.sender===id),'EVM account does not match this wallet.')
  }else check(!j.evm,'Expected the exact EVM wallet alias.')
  if(!j.out&&!j.sender)check(BigInt(j.n??j.amount)<=100000000000000n,'Deposit exceeds escrow capacity.')
  if(j.out||j.sender)check(BigInt(j.n??j.amount)>0n&&BigInt(j.n??j.amount)<=10000000000000n,'Maximum withdrawal is 10,000 GH0ST.')
 }
 return address
}
export function routeAccount(a,address){
 check(address===instantBox||address===box)
 if(address===box)return a
 check(a.instant_escrow===instantBox.slice(2).toLowerCase()&&typeof a.instant_balance==='string'&&/^[0-9]{1,16}$/.test(a.instant_balance),'Instant escrow is inactive.')
 return {...a,wrapped_escrow:a.instant_escrow,wrapped_balance:a.instant_balance}
}
export const operator='0xe1a3547af30e35444cab740d54eb289de24c2f39'
export const scale=1000000000n, registration=7998n, burnFee=5981n
export const abi=new Interface([
 'function balanceOf(address) view returns(uint256)','function available() view returns(uint256)',
 'function allowance(address,address) view returns(uint256)','function approve(address,uint256) returns(bool)',
 'function deposit(uint256,bytes32)','event Deposited(uint256 indexed nonce,address indexed payer,bytes32 indexed arqRecipient,uint256 tokenAmount,uint128 units)',
 'function first() view returns(uint64)','function epoch() view returns(bytes32)',
 'function verifier() view returns(address)','function reserve() view returns(uint256)',
 'function walletDayLimit() view returns(uint256)','function depositedToday(address) view returns(uint256)',
 'function usedToday() view returns(uint256)','function paused() view returns(bool)',
 'function capacity() view returns(uint256)','function singleLimit() view returns(uint256)',
 'function dayLimit() view returns(uint256)','function generation() view returns(uint64)',
 'event Released(bytes32 indexed burnId,address indexed recipient,uint256 tokenAmount,uint128 units)',
 'event Advanced(bytes32 indexed burnId,address indexed recipient,uint128 units)',
 'event Transfer(address indexed from,address indexed to,uint256 value)'
])
export function check(ok,message='Receipt mismatch. Stop and check the transaction before proceeding.'){
 if(!ok) throw Error(message)
}
export const fmt=n=>formatUnits(n,9).replace(/\.0$/,'')
export function units(s){
 check(/^\d{1,30}(\.\d{1,9})?$/.test(s),'Enter an amount with up to 9 decimal places.')
 const n=parseUnits(s,9)
 check(n>0n&&n<2n**128n,'Enter a positive amount within the bridge limit.')
 return n
}
export const valid=s=>/^[a-f0-9]{64}$/.test(s)&&!/^0+$/.test(s)
export function wallet(s){
 const a=getAddress(s)
 check(a!==box&&a!==instantBox&&a!==instantVerifier&&a!==token&&!/^0x0+$/.test(a),'Select a receiving wallet.')
 return a
}
export function event(r,name,address){
 return r.logs.filter(l=>!l.removed&&getAddress(l.address)===address&&l.topics[0]===abi.getEvent(name).topicHash)
   .map(l=>abi.parseLog(l).args)
}
export function verifyRH(r,j){
 const box=escrowFor(j)
 const n=BigInt(j.n), pay=j.out, amount=n*scale
 check(Number(r.status)===1&&r.transactionHash.toLowerCase()===(pay?j.paid:j.rh).toLowerCase())
 const matches=event(r,'Transfer',token).filter(e=>e.from===(pay?box:j.addr)&&e.to===(pay?j.addr:box)&&e.value===amount)
 check(matches.length===1)
 if(pay){
   if(box===instantBox){
    const hits=event(r,'Released',box).filter(e=>e.burnId==='0x'+j.tx&&e.recipient===j.addr&&e.units===n&&e.tokenAmount===amount)
    check(hits.length===1)
    return
   }
   check(event(r,'Advanced',box).some(e=>e.burnId==='0x'+j.tx&&e.recipient===j.addr&&e.units===n))
 }else{
   const deposits=event(r,'Deposited',box).filter(e=>e.payer===j.addr&&e.arqRecipient==='0x'+j.arq&&e.units===n&&e.tokenAmount===amount)
   check(deposits.length===1)
   return solidityPackedKeccak256(['string','uint64','address','uint256'],['GH0ST_RH_DEPOSIT_V1',4663,box,deposits[0].nonce]).slice(2)
 }
}
// This checks the RPC's report against the release roster. Verification of
// the cryptographic certificate remains a separate operation.
export function checkReceiptRoster(row,release=cutover){
 check(Number.isSafeInteger(row.height)&&row.height>=4&&Array.isArray(row.seats),'Missing receipt height or voters.')
 const current=depositRoute(release)===instantBox && row.height>=release.first
 checkHead({...row,votes:row.votes??row.seats.length},current?release:null)
 return current
}
export function verifyARQ(r,j,reg=false,release=cutover){
 const box=escrowFor(j)
 const expanded=checkReceiptRoster(r,release)
 if(box===instantBox)check(expanded,'Withdrawal predates the enrolled roster.')
 check(r.chain===chain&&r.tx===(reg?j.reg:j.tx)&&r.success===true&&r.asset==='wGH0ST'&&
  getAddress(r.robinhood_escrow)===box&&r.action==='wgh0st-'+(reg?'register':j.out?'burn':'deposit'))
 if(reg||j.out)check(r.sender===j.arq&&r.fee_asset==='wGH0ST')
 if(!reg)check(r.amount===j.n&&(j.out?getAddress(r.robinhood_recipient)===j.addr:r.recipient===j.arq&&r.proof_digest===j.proof))
}
export function checkWire(w,j,ac){
 const box=escrowFor(j)
 const reg=!ac.registered
 check(w.length===(reg?5398:3481),'Unexpected wallet signature size.')
 const hex=(a,b)=>hexlify(w.slice(a,b)).slice(2)
 const le=(a,b)=>BigInt(hexlify(w.slice(a,b).reverse()))
 check(le(0,2)===1n&&hex(2,34)===chain&&hex(34,66)===j.arq&&le(66,74)===BigInt(ac.nonce)&&
   le(74,82)===0n&&le(82,90)>BigInt(ac.height)&&le(90,98)===70000n&&le(98,114)===1n&&
   w[114]===(reg?8:10)&&getAddress('0x'+hex(115,135))===box&&w[w.length-3310]===1,
   'Wallet signature expired or does not match the account, network or fee.')
 if(!reg)check(getAddress('0x'+hex(135,155))===j.addr&&le(155,171)===BigInt(j.n),'Withdrawal address or amount mismatch.')
 return hexlify(sha3_256(w)).slice(2)
}

export function checkDeposit(call,j){
 const box=escrowFor(j)
 check(getAddress(call.to)===box&&valid(j.arq),'Invalid deposit route.')
 const [amount,recipient]=abi.decodeFunctionData('deposit',call.data)
 check(amount===BigInt(j.n)*scale&&recipient==='0x'+j.arq&&call.data===abi.encodeFunctionData('deposit',[amount,recipient]),'Deposit amount or full ARQ recipient changed.')
 return recipient
}

// A release pin is published only after the guardian binding, funding and
// end-to-end canary succeed. Never source it from a URL, receipt or RPC.
export const cutover = null

export function routeContext(address){
 check(address===instantBox||(box!==null&&address===box),'Unknown escrow.')
 const instant=address===instantBox
 return Object.freeze({box:address,instant,base:instant?'/bridge/instant/':'/bridge/',
   storeKey:instant?'gh0st.arq.instant.v1':'gh0st.arq.v1'})
}

export function historyFor(storage,address){
 const {storeKey}=routeContext(address)
 const raw=JSON.parse(storage.getItem(storeKey)||'[]')
 check(Array.isArray(raw),'Invalid saved history.')
 return raw.filter(j=>j&&typeof j==='object'&&(j.escrow===undefined?box:j.escrow)===address)
}

// The public bridge never uses the historical replay default.
export function publicBridge(release=cutover){
 check(release?.first===79125&&release.epoch==='a7511138cc2c2fd969408546a3271d9d5928961f42bc75b0433dd17f7c0fdf15'&&
       depositRoute(release)===instantBox,'Bridge paused. Wait for the verified 12-validator route.')
 return routeContext(instantBox)
}

export function depositRoute(release=cutover){
 if(release===null)return box
 check(Number.isSafeInteger(release.first)&&release.first>4&&valid(release.epoch)&&
   release.roster===instantRoster&&Number.isSafeInteger(release.generation)&&release.generation>=2,
   'Incomplete bridge release.')
 return instantBox
}

export function verifyBinding(release,first,epoch,generation){
 check(depositRoute(release)===instantBox&&first===BigInt(release.first)&&
       epoch===BigInt('0x'+release.epoch)&&generation===BigInt(release.generation),
       'The enrolled escrow does not match this bridge release.')
}

export function validateNewJob(j,release=cutover){
 const route=escrowFor(j)
 check(route===publicBridge(release).box,'This route is closed for new signatures. Check the original transfer receipt.')
 return route
}

export function checkHead(block,release=cutover){
 const active=depositRoute(release)===instantBox
 const n=active?12:4,minimum=active?8:3
 check(block.chain===chain&&block.profile==='ARQ_CAT5_BLOCK_V1'&&(block.validator_count??4)===n&&(block.quorum??3)===minimum&&
   Number.isSafeInteger(block.votes)&&block.votes>=minimum&&block.votes<=n&&
   // votes counts precommits. seats is the independent Category 5 certificate.
   Array.isArray(block.seats)&&block.seats.length>=minimum&&block.seats.length<=n&&
   new Set(block.seats).size===block.seats.length&&
   block.seats.every(i=>Number.isInteger(i)&&i>=0&&i<n)&&
   (active?block.roster===instantRoster&&Number.isSafeInteger(block.height)&&block.height>=release.first:
   (block.roster==null||block.roster==='f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a')),
   'Waiting for the enrolled ARQ validator set.')
}
