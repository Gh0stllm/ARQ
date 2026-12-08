// Run on the claim host as the claim service user with a treasury-signed envelope.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { recordOnce, verifyProof } from './server.mjs';
import { amount, chain } from './site/terms.js';
const treasury = '8c0942e3c530e7392dc4d637bcd96b12a49f82847c1e298adeeba199a27746aa';

const api = 'https://vmi3773799.contaboserver.net/v1';
export async function settle(dir, input, readNetwork = fetch, expectedSigner) {
  const proof = JSON.parse(fs.readFileSync(dir+'/proof.json'));
  verifyProof(proof, expectedSigner);
  const saved = dir+'/payout.json';
  if (!fs.existsSync(saved)) {
    const wire = fs.readFileSync(input);
    // Version 1, ML-DSA transfer, one signature, fixed offsets from docs/wire-v1.md.
    if (wire.length !== 3473 || wire.readUInt16LE(0) !== 1 || wire.subarray(2,34).toString('hex') !== chain ||
        wire.subarray(34,66).toString('hex') !== treasury || wire[114] !== 1 || wire[163] !== 1 ||
        wire.subarray(115,147).toString('hex') !== proof.recipient || wire.readBigUInt64LE(147) !== BigInt(amount) ||
        wire.readBigUInt64LE(155) !== 0n || wire.readBigUInt64LE(90) > 70000n ||
        wire.readBigUInt64LE(98) !== 1n || wire.readBigUInt64LE(106) !== 0n) throw Error('Envelope differs from the authorized treasury payout.');
    recordOnce(dir, 'payout.json', {wire:wire.toString('hex')});
  }
  const wire = Buffer.from(JSON.parse(fs.readFileSync(saved)).wire,'hex');
  const tx = createHash('sha3-256').update(wire).digest('hex');
  const receiptUrl = api+'/transactions/'+tx;
  let receipt = await readNetwork(receiptUrl);
  if (receipt.status === 404) {
    const result = await readNetwork(api+'/transactions',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:wire});
    if (!result.ok) throw Error('Submission HTTP '+result.status+'. Check the recorded transaction '+tx+' before retrying.');
    for(let i=0;i<12;i++){
      receipt = await readNetwork(receiptUrl);
      if(receipt.status!==404)break;
      await new Promise(r=>setTimeout(r,500));
    }
  }
  if (!receipt.ok) throw Error('Final receipt pending for '+tx+'. Rerun settlement to reconcile.');
  const r = await receipt.json();
  if (r.tx !== tx || r.chain !== chain || r.action !== 'transfer' || r.sender !== treasury || r.recipient !== proof.recipient ||
      r.amount !== amount || r.success !== true || !(r.votes >= 3)) throw Error('Unexpected finalized receipt for '+tx);
  recordOnce(dir, 'paid.json', {tx, height:r.height});
  console.log('Paid in block '+r.height+': '+tx);
}
