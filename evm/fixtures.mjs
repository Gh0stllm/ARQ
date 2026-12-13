import { ml_dsa87 as ml } from '@noble/post-quantum/ml-dsa.js'
import { slh_dsa_shake_256s as slh } from '@noble/post-quantum/slh-dsa.js'
import { Wallet, Interface, concat, getCreateAddress, parseEther } from 'ethers'
import { approve,chainId } from './approval.mjs'
import fs from 'node:fs'
import solc from 'solc'
const dir=process.argv[2]
const {chain}=JSON.parse(fs.readFileSync(dir+'/net/fixture.json'))
const plain=Wallet.createRandom(), secure=Wallet.createRandom()
const A=plain.address.toLowerCase(), B=secure.address.toLowerCase()
const receiver=Wallet.createRandom().address.toLowerCase()
const a=ml.keygen(), b=slh.keygen()
const save=(name,obj)=>fs.writeFileSync(dir+'/'+name+'.json',JSON.stringify(obj),{mode:0o600})
save('funding',{chain,standard:A,protected:B,publicKey:concat([a.publicKey,b.publicKey])})
const source='pragma solidity 0.8.30; contract Meter { uint public value; event Added(address indexed by,uint x); function add(uint x) external { value+=x; emit Added(msg.sender,x); } function fail() external { value=777; revert(); } }'
const compiled=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{'Meter.sol':{content:source}},settings:{evmVersion:'shanghai',outputSelection:{'*':{'*':['abi','evm.bytecode.object']}}}}))).contracts['Meter.sol'].Meter
const meter=new Interface(compiled.abi)
const contract=getCreateAddress({from:A,nonce:0}).toLowerCase()
const fee=1000000000n
const tx=(wallet,nonce,fields)=>wallet.signTransaction({type:2,chainId,nonce,gasLimit:21000,maxPriorityFeePerGas:fee,maxFeePerGas:fee,...fields})
const deployment=await plain.signTransaction({chainId,type:0,nonce:0,gasLimit:500000,gasPrice:fee,data:'0x'+compiled.evm.bytecode.object})
const call=(i,func,args)=>tx(secure,i,{to:contract,gasLimit:100000,data:meter.encodeFunctionData(func,args)})
const protectedTx=raw=>({raw,proof:approve(chain,raw,secure.address,{ml:a.secretKey,slh:b.secretKey})})
const add=protectedTx(await call(0,'add',[42]))
const fail=protectedTx(await call(1,'fail',[]))
const pay=protectedTx(await tx(secure,2,{to:receiver,value:parseEther('0.125')}))
const transfer=await tx(plain,1,{to:receiver,value:parseEther('0.5'),gasLimit:30000,accessList:[{address:receiver,storageKeys:[]}]})
save('cases',{A,B,receiver,contract,deployment,transfer,add,fail,pay,read:meter.encodeFunctionData('value'),
 wrong:await tx(plain,0,{to:receiver,chainId:1}),changed:await call(0,'add',[43]),
 overspend:await tx(plain,0,{to:receiver,value:parseEther('5000')})})
let nonce=2
const peak=process.argv.includes('--peak')
const sizes=peak?[100,500,1000,2000,5000,10000,10000]:[100,500,1000,2000,2000,2000,2000]
save('load',{sizes})
for (const [i,size] of sizes.entries()){
 const rows=[]
 for(let n=0;n<size;n++)rows.push({raw:await tx(plain,nonce++,{to:receiver,value:1000000000n})})
 save('batch'+(10+i),rows)
}
a.secretKey.fill(0);b.secretKey.fill(0)
console.log('Prepared disposable EVM fixtures with',nonce,'standard nonces and 3 protected transactions')
