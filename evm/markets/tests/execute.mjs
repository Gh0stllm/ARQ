// Generate disposable signed cases entirely in memory. The isolated native
// signing domain makes these approvals unusable on ARQ mainnet.
import {factory,market} from '../compile.mjs'
import {unit,supply,quote,swap} from '../web/math.mjs'
import {Wallet,getBytes,concat,getCreateAddress,Transaction} from 'ethers'
import {createHash} from 'node:crypto'
import {ml_dsa87 as ml} from '@noble/post-quantum/ml-dsa.js'
import {slh_dsa_shake_256s as slh} from '@noble/post-quantum/slh-dsa.js'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const owner=Wallet.createRandom(),guest=Wallet.createRandom(),a=ml.keygen(),b=slh.keygen()
const ctx=Buffer.from('ARQ_EVM_APPROVAL_V1'),chain=Buffer.alloc(32,34)
const pad=getCreateAddress({from:owner.address,nonce:1}),pool=getCreateAddress({from:pad,nonce:1})
const cases=[]
async function sign(label,nonce,to,data,value=0n,success=true,who=owner){
 const raw=await who.signTransaction({type:0,gasPrice:unit,chainId:0x41525101,nonce,to,data,value,gasLimit:2000000})
 const body=Buffer.from(getBytes(raw)),len=Buffer.alloc(4);len.writeUInt32LE(body.length)
 const parts=[Buffer.from('ARQ_EVM_LIVE_V1'),len,body]
 if(who===owner){
  const digest=createHash('sha3-256').update(ctx).update(chain).update(getBytes(owner.address)).update(getBytes(Transaction.from(raw).hash)).digest()
  parts.push(ml.sign(digest,a.secretKey,{context:ctx}),slh.sign(digest,b.secretKey,{context:ctx}))
 }
 cases.push({label,body:Buffer.concat(parts).toString('hex'),success})
}
const deadline=1900050
const launch=(ticker='LUMA')=>factory.abi.encodeFunctionData('launch',['Luma',ticker,deadline])
const call=(method,...args)=>market.abi.encodeFunctionData(method,args)
await sign('enroll',0,'0x41525101000000000000000000000000000000fd',concat([a.publicKey,b.publicKey]))
await sign('deploy',1,null,factory.code)
await sign('launch',2,pad,launch())
await sign('standard launch',0,pad,launch('TEST'),0n,false,guest)
await sign('standard buy',1,pool,call('buy',1,deadline),unit*unit,false,guest)
const seeded=process.argv.includes('--funded')
let tested=pool,seed=0n,paid=2n*unit,tokens,back
if(seeded){
 const {funded}=await import('../compile-funded.mjs')
 seed=10000n*unit
 tested=getCreateAddress({from:owner.address,nonce:3})
 const create=(before=pool,end=deadline)=>concat([funded.code,funded.abi.encodeDeploy([before,seed,end])])
 const price=(x,y,a)=>y*a*997n/(1000n*x+997n*a)
 paid=25n*unit
 tokens=price(seed,supply,paid)
 back=price(supply-tokens,seed+paid,tokens)
 await sign('funded launch',3,null,create(),seed*unit)
 await sign('standard trade',2,tested,call('buy',1,deadline),unit*unit,false,guest)
 await sign('buy',4,tested,call('buy',tokens,deadline),paid*unit)
 await sign('sell',5,tested,call('sell',tokens,back,deadline))
 await sign('stale minimum',6,tested,call('buy',tokens,deadline),paid*unit,false)
 await sign('missing seed',7,null,create(),0n,false)
 await sign('stale deploy',8,null,create(pool,1899999),seed*unit,false)
 await sign('wrong original',9,null,create(pad),seed*unit,false)
 await sign('original buy',10,pool,call('buy',1,deadline),unit*unit)
 await sign('original now active',11,null,create(),seed*unit,false)
 await sign('large buy',12,tested,call('buy',1,deadline),50000n*unit*unit)
 await sign('unprotected transfer',13,tested,call('transfer',guest.address,1),0n,false)
 await sign('standard deploy',3,null,create(),seed*unit,false,guest)
} else {
const initial={reserve:0n,inventory:supply}
tokens=quote(initial,true,paid)
await sign('buy',3,pool,call('buy',tokens,deadline),paid*unit)
await sign('bad payout target',4,pool,call('transfer',guest.address,1),0n,false)
await sign('slippage',5,pool,call('buy',tokens,deadline),unit*unit,false)
await sign('expired',6,pool,call('sell',tokens,1,1899999),0n,false)
back=quote(swap(initial,true,paid,tokens),false,tokens)
await sign('sell',7,pool,call('sell',tokens,back,deadline))
await sign('duplicate',8,pad,launch(),0n,false)
await sign('reserved',9,pad,launch('ARQ'),0n,false)
await sign('invalid character',10,pad,launch('aBC'),0n,false)
await sign('no minimum',11,pool,call('buy',0,deadline),unit*unit,false)
await sign('reserve limit',12,pool,call('buy',1,deadline),10n*unit*unit,false)
await sign('oversized deadline',13,pool,call('buy',1,deadline+80),unit*unit,false)
await sign('unprotected allowance',14,pool,call('approve',guest.address,1),0n,false)
await sign('overdraw',15,pool,call('sell',1,1,deadline),0n,false)
await sign('set allowance',16,pool,call('approve',owner.address,10),0n,true)
await sign('replace without clearing',17,pool,call('approve',owner.address,8),0n,false)
await sign('clear allowance',18,pool,call('approve',owner.address,0),0n,true)
for(let i=2;i<=8;i++)await sign('pool '+i,17+i,pad,launch('TOK'+i))
await sign('ninth pool',26,pad,launch('TOK9'),0n,false)
}
a.secretKey.fill(0);b.secretKey.fill(0)
const addr=x=>x.toLowerCase()
const input=JSON.stringify({owner:addr(owner.address),guest:addr(guest.address),pad:addr(pad),original:addr(pool),pool:addr(tested),cases,seed:seeded?String(seed):undefined,
 amount:String(seed+paid),tokens:tokens.toString(),back:back.toString(),supply:supply.toString(),
 balance:call('balanceOf',owner.address),stock:call('balanceOf',tested),reserve:call('reserve'),quote:call('quote',true,paid)})
const test=spawnSync('cargo',['test','--offline','--locked','-p','arq-evm','--lib','market_vectors','--','--ignored','--nocapture'],
 {input,stdio:['pipe','inherit','inherit'],cwd:fileURLToPath(new URL('../../../',import.meta.url))})
if(test.status!==0)throw Error('Market execution failed')
