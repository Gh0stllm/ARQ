import { getAddress, getBytes, ZeroAddress } from 'ethers';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { sha3_256 } from '@noble/hashes/sha3.js';

const te = new TextEncoder();
const utf8 = s => te.encode(s);

function hex(b) { return Array.from(b).map(x => x.toString(16).padStart(2,'0')).join(''); }
function fromHex(s) { if(!/^[a-f0-9]{64}$/.test(s)) throw new Error('expected 64 lowercase hex characters'); return Uint8Array.from({length:s.length/2},(_,i)=>parseInt(s.slice(i*2,i*2+2),16)); }

function u16LE(n) { const b=new Uint8Array(2); new DataView(b.buffer).setUint16(0,Number(n),true); return b; }
function u64LE(n) { const b=new Uint8Array(8); new DataView(b.buffer).setBigUint64(0,BigInt(n),true); return b; }
function u128LE(n) { const b=new Uint8Array(16); const v=new DataView(b.buffer); const lo=BigInt(n)&0xFFFFFFFFFFFFFFFFn; const hi=BigInt(n)>>64n; v.setBigUint64(0,lo,true); v.setBigUint64(8,hi,true); return b; }

function cat(...arrays) {
  const len = arrays.reduce((a,b)=>a+b.length,0);
  const out = new Uint8Array(len);
  let off=0; for(const a of arrays){out.set(a,off);off+=a.length;}
  return out;
}

export function signEnvelope({keyFile,chain,sender,nonce,expiry,recipient,amount,register,wrapped}){
  // --- validate keyFile ---
  if(!(keyFile instanceof Uint8Array)||keyFile.length!==4033) throw new Error('keyFile must be 4033 bytes');
  if(keyFile[0]!==1) throw new Error('keyFile tag must be 1');
  const sk = keyFile.subarray(1); // 4032 bytes

  // --- derive public key & policy & address ---
  const pk = ml_dsa65.getPublicKey(sk); // 1952 bytes
  if(pk.length!==1952) throw new Error('unexpected pk length');
  const policy = cat(new Uint8Array([1]), pk); // tag1 || pk1952
  const address = sha3_256(cat(utf8('ARQ_ACCOUNT_V1'), policy));

  // --- validate chain ---
  if(typeof chain!=='string'||chain.length!==64) throw new Error('chain must be 32-byte hex');
  const chainBytes = fromHex(chain);

  // --- validate sender ---
  if(typeof sender!=='string'||sender.length!==64) throw new Error('sender must be 32-byte hex');
  const senderBytes = fromHex(sender);
  if(!register && !senderBytes.every((v,i)=>v===address[i])) throw new Error('sender does not match derived address');
  if(register && !senderBytes.every((v,i)=>v===address[i])) throw new Error('sender must match derived address for initial key registration');

  // --- validate amounts & fields ---
  const nonceBI = BigInt(nonce);
  const expiryBI = BigInt(expiry);
  if(nonceBI<0n||expiryBI<0n||nonceBI>=2n**64n||expiryBI>=2n**64n) throw new Error('nonce/expiry must be non-negative');

  // --- build action ---
  let action;
  if (wrapped !== undefined) {
    if (register || !wrapped || !['register','transfer','burn'].includes(wrapped.action)) throw Error('Invalid wGH0ST action.');
    const escrow = getAddress(wrapped.escrow);
    if (escrow === ZeroAddress) throw Error('Missing Robinhood escrow.');
    const route = getBytes(escrow);
    if (wrapped.action === 'register') {
      action = cat(Uint8Array.of(8), route, policy);
    } else {
      const units = BigInt(amount);
      if (units <= 0n || units >= 2n**128n) throw Error('Invalid wGH0ST amount.');
      if (wrapped.action === 'transfer') {
        if (!/^[0-9a-fA-F]{64}$/.test(recipient) || /^0{64}$/.test(recipient)) throw Error('Missing ARQ recipient.');
        action = cat(Uint8Array.of(9), route, fromHex(recipient), u128LE(units));
      } else {
        const destination = getAddress(recipient);
        if (destination === ZeroAddress || destination !== getAddress(wrapped.returnWallet)) throw Error('Robinhood return wallet mismatch.');
        action = cat(Uint8Array.of(10), route, getBytes(destination), u128LE(units));
      }
    }
  } else if(register){
    action = cat(new Uint8Array([0]), policy);
  } else {
    if(typeof recipient!=='string'||recipient.length!==64) throw new Error('recipient must be 32-byte hex');
    const recipientBytes = fromHex(recipient);
    const amountBI = BigInt(amount);
    if(amountBI<=0n||amountBI>=2n**128n) throw new Error('amount must be positive');
    action = cat(new Uint8Array([1]), recipientBytes, u128LE(amountBI));
  }

  // --- build header ---
  const header = cat(
    u16LE(1),          // version
    chainBytes,        // chain 32
    senderBytes,       // sender 32
    u64LE(nonceBI),    // nonce
    u64LE(0n),         // policyVersion
    u64LE(expiryBI),   // expiry
    u64LE(70000n),     // gasLimit
    u128LE(1n)         // maxPrice
  );

  // --- sign ---
  const domain = utf8('ARQ_TX_V1');
  const signingPayload = cat(domain, header, action);
  const context = utf8('ARQ_TX_V1');
  const signature = ml_dsa65.sign(signingPayload, sk, { context });
  if(signature.length!==3309) throw new Error('unexpected signature length');

  // --- internal verify ---
  const valid = ml_dsa65.verify(signature, signingPayload, pk, { context });
  if(!valid) throw new Error('internal signature verification failed');

  // --- envelope ---
  const wire = cat(header, action, new Uint8Array([1]), signature);

  // --- tx id = sha3_256(wire) ---
  const id = hex(sha3_256(wire));
  const addressHex = hex(address);

  return { wire, id, address: addressHex };
}


export function createReceivingKey() {
  const {secretKey} = ml_dsa65.keygen();
  try { return cat(Uint8Array.of(1), secretKey); }
  finally { secretKey.fill(0); }
}
export function receivingAddress(file) {
  if (file.length !== 4033 || file[0] !== 1) throw Error('Choose an ARQ ML-DSA-65 signing file.');
  const publicKey = ml_dsa65.getPublicKey(file.subarray(1));
  return hex(sha3_256(cat(utf8('ARQ_ACCOUNT_V1'), Uint8Array.of(1), publicKey)));
}
