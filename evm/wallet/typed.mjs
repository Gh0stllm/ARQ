import {Signature,TypedDataEncoder,verifyTypedData,concat,getAddress,keccak256,toBeHex} from 'ethers'
import {gas,totalFee,gateway} from './return.mjs'

const domain={name:'ARQ GH0ST Return',version:'1',chainId:0x41525101,verifyingContract:gateway}
const types={ReturnToRobinhood:[
 ['recipient','address'],['receiveGH0ST','string'],['debitWGH0ST','string'],['feeWGH0ST','string'],
 ['gasLimit','uint256'],['gasPriceWei','uint256'],['nonce','uint256'],['validThroughBlock','uint256'],
 ['destinationChainId','uint256'],['callHash','bytes32']
].map(([name,type])=>({name,type}))}
const display=n=>String(n/1000000000n)+'.'+String(n%1000000000n).padStart(9,'0')

export function review(intent,recipient,amount,nonce,end){
 const call=intent.tx.data
 const message={recipient:getAddress(recipient),receiveGH0ST:display(amount),debitWGH0ST:display(amount+totalFee),
  feeWGH0ST:display(totalFee),gasLimit:gas,gasPriceWei:1000000000n,nonce,validThroughBlock:end,
  destinationChainId:4663,callHash:keccak256(call)}
 const request=TypedDataEncoder.getPayload(domain,types,message)
 return {request,encode(signature){
   const sig=Signature.from(signature).serialized
   if(verifyTypedData(domain,types,message,sig)!==message.recipient)throw Error('Return signature mismatch.')
   return concat(['0x7e',toBeHex(end,8),call,sig])
 }}
}
