import {network,roster} from '../explorer/network/roster.mjs'
import {reconcile,state} from '../explorer/votes.mjs'

// The same-origin guard has verified the certificate. Require a match to
// the active mainnet epoch before displaying any extra observed votes.
function blockFor(b){
  return {...b,seats:b?.signers,archive_sha256:b?.archive,quorum:8,chain:network,profile:'ARQ_CAT5_BLOCK_V1'}
}
export function ready(p){
  return !!p?.ready && p.block?.height===p.height && roster(blockFor(p.block))?.count===12
}
export function participation(b){
  const board=document.createElement('a')
  board.href='https://explorer.arq.fyi/validators/'
  board.className='mainnetSeats'
  const block=blockFor(b)
  function render(feed){
    const row=reconcile(block,feed)
    if(!row)return
    board.replaceChildren()
    const labels={included:'in certificate',voted:'voted outside certificate',unknown:'vote unconfirmed'}
    for(let i=0;i<12;i++){
      const badge=document.createElement('span')
      badge.className=state(row,i)
      badge.title='V'+i+' · '+labels[badge.className]
      badge.setAttribute('aria-label',badge.title)
      badge.textContent='V'+i
      board.append(badge)
    }
    const key=document.createElement('small')
    key.textContent=(row.voted.length===12?'':'≥')+row.voted.length+' voted  ·  '+row.certificate.length+' in certificate ↗'
    board.append(key)
    return row.voted.length===12
  }
  render()
  async function load(retry){
    if(!board.isConnected)return
    try{
      const response=await fetch('/v1/participation',{cache:'no-store',signal:AbortSignal.timeout(2300)})
      if(response.ok&&render(await response.json()))return
    }catch{}
    if(retry&&board.isConnected)setTimeout(()=>load(false),1400)
  }
  queueMicrotask(()=>load(true))
  return board
}
