import {createReceivingKey} from '../../gh0st-wallet/vendor/arq-native.mjs'
import {encrypt,unlock,parse} from '../../gh0st-wallet/src/vault.js'
export async function make(password){
 const key=createReceivingKey()
 try{return await encrypt(key,password)}finally{key.fill(0)}
}
export async function confirm(text,password,expected){
 const vault=parse(text)
 if(vault.address!==expected)throw Error('Choose the file for this address.')
 const secret=await unlock(vault,password)
 secret.fill(0)
 return vault.address
}
