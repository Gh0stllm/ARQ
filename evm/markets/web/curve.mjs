import {supply,unit,virtual,format} from './math.mjs'

import {seed} from '../luma-config.mjs'
// Pinned Market runtime. Both assets have nine decimals in the pricing math.
export const cap=10n*unit
export function curve(reserve,inventory,seeded=false){
 const offset=seeded?0n:virtual
 if(reserve<0n||(!seeded&&reserve>cap)||inventory<=0n||inventory>supply||
    (offset+reserve)*inventory<(seeded?seed:virtual)*supply)throw Error('Invalid market state.')
 const k=(offset+reserve)*inventory
 // Marginal wGH0ST per million tokens at fixed current k, before pool fees.
 // Display only. The signer uses the actual contract quote for each order.
 const priceAt=r=>Number((offset+r)**2n*10n**18n/k)/1e12
 const circulating=supply-inventory
 const state=seeded?'Uncapped':reserve===cap?'At cap':!reserve?'Awaiting first buy':!circulating?'Fees remaining':'Active'
 // The funded chart starts at the minimum feasible reserve at current k.
 const start=seeded?(k+supply-1n)/supply:0n
 const end=seeded?reserve*2n:cap
 return {reserve,inventory,circulating,priceAt,state,seeded,start,end,
  percent:seeded?format(circulating*100n*unit/supply):format(reserve*10n),spot:priceAt(reserve)}
}

export function trade({buy,amountIn,amountOut,reserveAfter,inventoryAfter},height,seeded=false){
 const {spot}=curve(reserveAfter,inventoryAfter,seeded)
 if(!Number.isSafeInteger(height)||height<=0||amountIn<=0n||amountOut<=0n)throw Error('Invalid trade.')
 const tokens=buy?amountOut:amountIn,paid=buy?amountIn:amountOut
 return {height,buy,paid,tokens,spot,price:Number(paid*10n**18n/tokens)/1e12}
}
