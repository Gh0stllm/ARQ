// Integer base units. A closed UTC day is allocated only once by the operator.
// Inputs are simulations. No signing, minting or bridge keys exist here.
export const unit=1000000000n, cap=1000n*unit
export function allocation(funding,fees,shares){
 if(typeof funding!=='bigint'||typeof fees!=='bigint'||funding<0n||fees<0n)throw Error('Invalid inputs')
 let total=0n
 for(const [address,n] of shares){
  if(!/^[a-f0-9]{64}$/.test(address)||/^0+$/.test(address)||!Number.isSafeInteger(n)||n<=0)throw Error('Invalid work')
  total+=BigInt(n)
 }
 const feePart=fees/5n>cap?cap:fees/5n
 const budget=feePart+(funding>cap-feePart?cap-feePart:funding)
 const rows=[]
 let allocated=0n
 for(const [address,n] of shares){
  const amount=budget*BigInt(n)/total
  rows.push({address,shares:n,units:amount.toString()})
  allocated+=amount
 }
 const fromFees=allocated>feePart?feePart:allocated
 return {trial:true,paid:'0',cap:cap.toString(),available:budget.toString(),feeUnits:fromFees.toString(),
  fundedUnits:(allocated-fromFees).toString(),allocated:allocated.toString(),unassigned:(budget-allocated).toString(),rows}
}
