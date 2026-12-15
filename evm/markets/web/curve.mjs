import {supply,unit,virtual,format} from './math.mjs'

// Pinned Market runtime. Both assets have nine decimals in the pricing math.
export const cap=10n*unit
export function curve(reserve,inventory){
 if(reserve<0n||reserve>cap||inventory<=0n||inventory>supply||
    (virtual+reserve)*inventory<virtual*supply)throw Error('Invalid market state.')
 const k=(virtual+reserve)*inventory
 // Marginal wGH0ST per million tokens at fixed current k, before pool fees.
 // Display only. The signer uses the actual contract quote for each order.
 const priceAt=r=>Number((virtual+r)**2n*10n**18n/k)/1e12
 const circulating=supply-inventory
 const state=reserve===cap?'At cap':!reserve?'Awaiting first buy':!circulating?'Fees remaining':'Active'
 return {reserve,inventory,circulating,priceAt,state,
  percent:format(reserve*10n),spot:priceAt(reserve)}
}

export function trade({buy,amountIn,amountOut,reserveAfter,inventoryAfter},height){
 const {spot}=curve(reserveAfter,inventoryAfter)
 if(!Number.isSafeInteger(height)||height<=0||amountIn<=0n||amountOut<=0n)throw Error('Invalid trade.')
 const tokens=buy?amountOut:amountIn,paid=buy?amountIn:amountOut
 return {height,buy,paid,tokens,spot,price:Number(paid*10n**18n/tokens)/1e12}
}
