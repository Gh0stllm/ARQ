// Only public fields. A scan can populate a draft, never authorize a payment.
export function parseDraft(raw,chain,account,now=Date.now()){
 const fail=()=>{throw Error('Use a fresh ARQ payment QR for the selected account.')}
 if(typeof raw!=='string'||raw.length>310)fail()
 const [tag,network,from,to,token,value,expires,...extra]=raw.split('|')
 if(tag!=='ARQ1'||network!==chain||from!==account||from===to||extra.length||
  !/^[a-f0-9]{64}$/.test(to)||/^0+$/.test(to)||!['ARQ','wGH0ST'].includes(token)||
  !/^[1-9][0-9]{0,38}$/.test(value)||BigInt(value)>=2n**128n||
  !/^[0-9]{13}$/.test(expires)||Number(expires)<=now||Number(expires)>now+330000)fail()
 return {to,token,n:BigInt(value),deadline:Number(expires)}
}
