import {roster} from './network/roster.mjs'
export function amount(raw, asset = 'ARQ') {
  if (raw == null || (typeof raw === 'number' && !Number.isSafeInteger(raw)) || !/^\d+$/.test(String(raw))) return '—';
  const n = BigInt(raw), scale = 1000000000n;
  const fraction = String(n % scale).padStart(9, '0').replace(/0+$/, '');
  return `${n / scale}${fraction ? '.' + fraction : ''} ${asset}`;
}

export const isTransactionId = id => typeof id === 'string' && /^[0-9a-f]{64}$/.test(id);

export function transactionCount(block) {
  if (Number.isSafeInteger(block.transaction_count) && block.transaction_count>=0) return block.transaction_count;
  if (Array.isArray(block.transactions)) return block.transactions.length;
  if (isTransactionId(block.tx)) return 1;
  return block.action==='empty' ? 0 : null;
}

export function payloadRecords(block) {
  const seen=new Set();
  const records=Array.isArray(block.transactions)&&block.transactions.length ? block.transactions : [block];
  return records.filter(record=>{
    if (!isTransactionId(record?.tx) || seen.has(record.tx)) return false;
    seen.add(record.tx);return true;
  });
}

export function recordedSeats(block) {
  if(block.height>3)return roster(block)?.seats.slice()??[]
  return Array.isArray(block.seats) ? [...new Set(block.seats.filter(s=>Number.isInteger(s)&&s>=0&&s<4))] : [];
}

export const automatedLabel = record => record.automated===true?'Yes':record.automated===false?'No':'Not reported';

// List responses are newest first. Never commit a partial or noncontiguous batch.
function ascending(page, first, last) {
  if (!Number.isSafeInteger(page.height) || page.height < last || !Array.isArray(page.blocks) || page.blocks.length !== last - first + 1) throw Error('Incomplete block page');
  const rows = page.blocks.slice().reverse();
  if (rows.some((row, i) => row?.height !== first + i)) throw Error('Noncontiguous heights');
  return rows;
}

export async function readWindow(get, current, target) {
  if (!Number.isSafeInteger(target) || target < 0) throw Error('Invalid head');
  if (!current.length) {
    const page = await get('/blocks?limit=25');
    if (page.height < target) throw Error('Stale history');
    const first = Math.max(1, page.height - 24);
    const rows = ascending(page, first, page.height);
    if (first === 1) return rows;
    const previous = await get(`/blocks?limit=1&before=${first}`);
    return [...ascending(previous, first-1, first-1), ...rows];
  }
  let tip = current.at(-1).height, rows = current;
  if (target < tip) throw Error('Stale head');
  while (tip < target) {
    const end = Math.min(target, tip + 100);
    const page = await get(`/blocks?limit=${end-tip}&before=${end+1}`);
    rows = [...rows, ...ascending(page, tip+1, end)].slice(-26);
    tip = end;
  }
  return rows;
}
