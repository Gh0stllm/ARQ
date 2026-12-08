import { spawnSync } from 'node:child_process';
import { verifyProof } from './server.mjs';
import { chain, amount, claimId } from './site/terms.js';
const base='https://vmi3773799.contaboserver.net';
const treasury='8c0942e3c530e7392dc4d637bcd96b12a49f82847c1e298adeeba199a27746aa';
const [, ,wallet,key,out] = process.argv;
async function get(path) {
  const r=await fetch(base+path,{redirect:'error'}); if(!r.ok)throw Error('HTTP '+r.status); return r.json();
}
async function main() {
  const proof=await get('/claim/api');
  if(proof.claimId!==claimId || proof.status!=='accepted') throw Error('There is no accepted claim awaiting payment.');
  verifyProof(proof);
  if(!wallet||!key||!out)throw Error('Usage: node prepare.mjs ARQ_WALLET OFFLINE_TREASURY_KEY NEW_SIGNED_FILE');
  const address=spawnSync(wallet,['address',key],{encoding:'utf8'});
  if(address.status!==0 || address.stdout.trim()!==treasury)throw Error('Treasury signing file mismatch.');
  const ac=await get('/v1/accounts/'+treasury);
  if(ac.address!==treasury||ac.chain!==chain||!Number.isSafeInteger(ac.height)||ac.version!=='0'||
    BigInt(ac.balance)<BigInt(amount)+140000n)throw Error('Treasury state mismatch or insufficient balance.');
  const action=ac.registered?['transfer',proof.recipient,amount]:['register'];
  const result=spawnSync(wallet,['sign',key,chain,treasury,ac.nonce,'0',String(ac.height+1000),'70000','1',out,...action],{stdio:'inherit'});
  if(result.status!==0)throw Error('Local signing did not complete.');
  console.log(ac.registered?'Transfer signed. Settle through the claim service using the signed file.':'Registration signed. Submit this registration to the native RPC, verify registration, then run prepare again with a new output file.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
