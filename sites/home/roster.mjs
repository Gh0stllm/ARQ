export const network='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
export const standby='8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6'
const initial='f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a'
// Display only. Activation is a trusted release input, never an RPC field.
export function roster(block,first=79125){
  const next=Number.isSafeInteger(first)&&first>4&&block?.height>=first
  const count=next?12:4,quorum=next?8:3
  const ok=block?.chain===network && block.profile==='ARQ_CAT5_BLOCK_V1' &&
    Number.isSafeInteger(block.height)&&block.height>3&&/^[a-f0-9]{64}$/.test(block.root) &&
    (next?block.validator_count===12&&block.quorum===8&&block.roster===standby:
     (block.validator_count??4)===4&&(block.quorum??3)===3&&(block.roster??initial)===initial)
  const seats=block?.seats
  if(!ok||!Array.isArray(seats)||!Number.isInteger(block.votes)||block.votes<quorum||block.votes>count||(!next&&block.votes!==seats.length)||seats.length<quorum||seats.length>count||
    new Set(seats).size!==seats.length||!seats.every(i=>Number.isInteger(i)&&i>=0&&i<count))return null
  return {count,quorum,seats}
}
