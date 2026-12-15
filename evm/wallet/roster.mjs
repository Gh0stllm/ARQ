// Pin the active ARQ roster independently of bridge availability.
export const chain='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
function check(ok,msg){if(!ok)throw Error(msg)}
export function checkReceiptRoster(row){
 check(Number.isSafeInteger(row.height)&&row.height>=4&&Array.isArray(row.seats),'Missing receipt height or voters.')
 checkHead({...row,votes:row.votes??row.seats.length})
}
export function checkHead(block){
 const n=12,minimum=8
 check(block.chain===chain&&block.profile==='ARQ_CAT5_BLOCK_V1'&&(block.validator_count??4)===n&&(block.quorum??3)===minimum&&
   Number.isSafeInteger(block.votes)&&block.votes>=minimum&&block.votes<=n&&
   Array.isArray(block.seats)&&block.seats.length>=minimum&&block.seats.length<=n&&new Set(block.seats).size===block.seats.length&&
   block.seats.every(i=>Number.isInteger(i)&&i>=0&&i<n)&&
   (block.roster==='8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6'&&Number.isSafeInteger(block.height)&&block.height>=79125),
   'Waiting for the enrolled ARQ validator set.')
}
