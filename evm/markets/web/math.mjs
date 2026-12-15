export const unit=1000000000n, supply=1000000000n*unit, virtual=1000n*unit
export function parse(value){
 if(!/^(0|[1-9]\d{0,29})(\.\d{1,9})?$/.test(value))throw Error('Use a positive amount with up to 9 decimal places.')
 const [whole,part='']=value.split('.')
 return BigInt(whole)*unit+BigInt(part.padEnd(9,'0'))
}
export function format(value){
 return (value/unit).toString()+('.'+(value%unit).toString().padStart(9,'0')).replace(/\.?0+$/,'')
}
export function quote({reserve,inventory},buy,amount){
 if(amount<=0n || amount>(buy?(1n<<128n)-1n:supply-inventory))throw Error('Amount outside the pool limits.')
 const x=virtual+reserve, effective=amount*997n
 const out=buy?inventory*effective/(x*1000n+effective):x*effective/(inventory*1000n+effective)
 if(!out||(!buy&&out>reserve))throw Error('Too little liquidity for this amount.')
 return out
}
export function swap(pool,buy,amount,min){
 if(min<=0n)throw Error('Minimum must be positive.')
 const out=quote(pool,buy,amount)
 if(out<min)throw Error('Price changed. Review your quote again.')
 const reserve=pool.reserve+(buy?amount:-out),inventory=pool.inventory+(buy?-out:amount)
 if((reserve+virtual)*inventory<(pool.reserve+virtual)*pool.inventory)throw Error('Invalid pool state.')
 return {inventory,reserve}
}
export function validate(name,ticker){
 if(name.length>32||!/^[A-Za-z0-9]+( [A-Za-z0-9]+)*$/.test(name))throw Error('Use 1–32 letters, numbers or single spaces.')
 if(!/^[A-Z][A-Z0-9]{2,7}$/.test(ticker))throw Error('Use 3–8 letters or digits, starting with a letter.')
 if(['ARQ','WGH0ST','GH0ST'].includes(ticker))throw Error('This ticker is reserved.')
}
