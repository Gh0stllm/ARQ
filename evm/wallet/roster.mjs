// Pin the active ARQ roster independently of bridge availability.
export const chain='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
function check(ok,msg){if(!ok)throw Error(msg)}
export function checkReceiptRoster(row){
 check(Number.isSafeInteger(row.height)&&row.height>=4&&Array.isArray(row.seats),'Missing receipt height or voters.')
 checkHead({...row,votes:row.votes??row.seats.length})
}
export function checkHead(block){
 const n=4,minimum=3
 check(block.chain===chain&&block.profile==='ARQ_CAT5_BLOCK_V1'&&(block.validator_count??4)===n&&(block.quorum??3)===minimum&&
   Number.isSafeInteger(block.votes)&&block.votes>=minimum&&block.votes<=n&&
   Array.isArray(block.seats)&&block.seats.length===block.votes&&new Set(block.seats).size===block.votes&&
   block.seats.every(i=>Number.isInteger(i)&&i>=0&&i<n)&&
   (block.roster==null||block.roster==='f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a'),
   'Waiting for the enrolled ARQ validator set.')
}
