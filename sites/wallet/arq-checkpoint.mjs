import {first,fetchCertificate,verifiedPayment} from '../../evm/wallet/certificates.mjs'
import {isWrappedAsset} from './wrapped-asset.mjs'
import { ml_dsa65, ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import { slh_dsa_shake_256s } from '@noble/post-quantum/slh-dsa.js';
import { sha3_256 } from '@noble/hashes/sha3.js';
import { bytesToHex, hexToBytes, concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import trust from './arq-checkpoint-trust.json' with {type:'json'};

const domain = utf8ToBytes('ARQ_CAT5_PAYMENT_V1');
const enroll = utf8ToBytes('ARQ_CAT5_ENROLL_V1');
const statementSize = domain.length + 32 * 6 + 8 + 16 + 1;
export const voteSize = statementSize + 4627 + 29792;
const origin = globalThis.location?.protocol==='chrome-extension:'?'https://vmi3773799.contaboserver.net':'';
function requireValue(ok, message) { if (!ok) throw Error(message); }
function decodePublic(str, size) {
  requireValue(typeof str==='string' && str.length===4*Math.ceil(size/3),'Invalid public key or endorsement length.');
  const v = Uint8Array.from(atob(str), c=>c.charCodeAt(0));
  requireValue(v.length===size,'Unexpected decoded length.');
  return v;
}
function uint(bytes) {
  let n=0n;
  for(let i=bytes.length-1;i>=0;i--) n=(n<<8n)+BigInt(bytes[i]);
  return n;
}
function rosterKeys(roster) {
  requireValue(roster.chain===trust.chain && roster.activation===trust.height && roster.roster===trust.roster &&
    Array.isArray(roster.keys) && roster.keys.length===4 && Array.isArray(roster.endorsements) && roster.endorsements.length===4,'Unrecognized validator roster.');
  const keys=roster.keys.map(k=>decodePublic(k,2656));
  const chain=hexToBytes(trust.chain);
  const id=sha3_256(concatBytes(utf8ToBytes('ARQ_CAT5_ROSTER_V1'),chain,...keys));
  requireValue(bytesToHex(id)===trust.roster,'Validator roster fingerprint mismatch.');
  const h=new Uint8Array(8);new DataView(h.buffer).setBigUint64(0,BigInt(trust.height),true);
  for(let seat=0;seat<4;seat++){
    const msg=concatBytes(enroll,chain,id,h,Uint8Array.of(seat));
    requireValue(ml_dsa65.verify(decodePublic(roster.endorsements[seat],3309),msg,decodePublic(trust.legacy[seat],1952),
      {context:enroll}),'A genesis validator endorsement failed.');
  }
  return keys;
}
function verifyVote(bytes, seat, keys, tx) {
  requireValue(bytes.length===voteSize && bytesToHex(bytes.subarray(0,domain.length))===bytesToHex(domain),'Invalid vote encoding.');
  const msg=bytes.subarray(0,statementSize);
  let off=domain.length;
  function take(n){const field=msg.subarray(off,off+n);off+=n;return field;}
  const chain=bytesToHex(take(32)), roster=bytesToHex(take(32)),height=uint(take(8));
  const tid=bytesToHex(take(32)), root=bytesToHex(take(32)), sender=bytesToHex(take(32)), recipient=bytesToHex(take(32));
  const amount=uint(take(16));
  requireValue(chain===trust.chain && roster===trust.roster && height===BigInt(trust.height) &&
    tid===tx && take(1)[0]===seat,'Vote belongs to another payment, checkpoint or seat.');
  const split=statementSize+4627, pk=keys[seat];
  requireValue(ml_dsa87.verify(bytes.subarray(statementSize,split),msg,pk.subarray(0,2592),{context:domain}),'Invalid ML-DSA-87 vote.');
  requireValue(slh_dsa_shake_256s.verify(bytes.subarray(split),msg,pk.subarray(2592),{context:domain}),'Invalid SLH-DSA-SHAKE-256s vote.');
  return {statement:bytesToHex(msg.subarray(0,-1)),seat,height:height.toString(),tx:tid,root,sender,recipient,amount:amount.toString()};
}
export function verifyEvidence(tx, roster, records, wire) {
  requireValue(/^[0-9a-f]{64}$/.test(tx) && records.length>=3 && records.length<=4,'A payment needs three distinct validator votes.');
  requireValue(bytesToHex(sha3_256(wire))===tx && wire.length>=164 && wire[0]===1 && wire[1]===0 &&
    bytesToHex(wire.subarray(2,34))===trust.chain && wire[114]===1,'Native payment envelope mismatch.');
  const keys=rosterKeys(roster);
  const groups=new Map(),seen=new Set();
  for(const {seat,bytes} of records){
    requireValue(Number.isInteger(seat)&&seat>=0&&seat<4&&!seen.has(seat),'Duplicate or invalid validator seat.');
    seen.add(seat);
    const v=verifyVote(bytes,seat,keys,tx);
    requireValue(v.sender===bytesToHex(wire.subarray(34,66)) && v.recipient===bytesToHex(wire.subarray(115,147)) &&
      v.amount===uint(wire.subarray(147,163)).toString(),'Vote disagrees with signed transfer.');
    const group=groups.get(v.statement) || {receipt:v,seats:[]};
    group.seats.push(seat);groups.set(v.statement,group);
  }
  for(const {receipt,seats} of groups.values()){
    if(seats.length>=3&&Number(receipt.height)<first) return {tx:receipt.tx,height:receipt.height,root:receipt.root,sender:receipt.sender,
      recipient:receipt.recipient,amount:receipt.amount,seats:seats.sort()};
  }
  throw Error('Votes disagree on the payment checkpoint.');
}
async function load(path,max) {
  const r=await fetch(origin+path,{credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
  requireValue(r.ok,'Payment proof unavailable (HTTP '+r.status+').');
  const reader=r.body.getReader(), parts=[];let size=0;
  for(;;){const {done,value}=await reader.read();if(done)break;
    size+=value.length;if(size>max){await reader.cancel();throw Error('Oversized payment proof.');}parts.push(value);}
  return concatBytes(...parts);
}
async function json(path,max){return JSON.parse(new TextDecoder().decode(await load(path,max)));}
const pilotTx = 'cc4e52bfd15f54e3d28223dc737eac7cda5cedc2e01e1f325130933920c4f1e3';
const blockDomain = utf8ToBytes('ARQ_CAT5_BLOCK_V1');
const blockMessageSize = blockDomain.length + 5*32 + 3*8 + 2;
const blockVoteSize = blockMessageSize + 4627 + 29792;

export function verifyBlockPayment(tx, roster, records, wire) {
  requireValue(bytesToHex(sha3_256(wire))===tx && wire[0]===1 && wire[1]===0 &&
    bytesToHex(wire.subarray(2,34))===trust.chain, 'Payment envelope mismatch.');
  const tag=wire[114], wrapped=tag===9 || tag===10;
  requireValue(tag===1 || wrapped,'Expected a transfer or wrapped burn.');
  const recipientStart=wrapped?135:115, recipientEnd=recipientStart+(tag===10?20:32);
  const auth=recipientEnd+16, sizes={1:3309,2:16224,3:19533};
  requireValue(wire.length===auth+1+sizes[wire[auth]],'Malformed transfer signature.');
  const escrow=wrapped?'0x'+bytesToHex(wire.subarray(115,135)):undefined;
  if(wrapped)requireValue(isWrappedAsset(escrow.slice(2)),'Unenrolled bridge escrow.');
  const keys=rosterKeys(roster), groups=new Map(), seen=new Set();
  for(const {seat,bytes} of records) {
    requireValue(Number.isInteger(seat) && seat>=0 && seat<4 && !seen.has(seat),'Invalid or duplicate seat.');
    seen.add(seat);
    if(bytes.length!==blockVoteSize)continue;
    const msg=bytes.subarray(0,blockMessageSize);
    let offset=0;
    function take(n){const v=msg.subarray(offset,offset+n);offset+=n;return v;}
    if(bytesToHex(take(blockDomain.length))!==bytesToHex(blockDomain) ||
       bytesToHex(take(32))!==trust.chain || bytesToHex(take(32))!==trust.roster)continue;
    const height=uint(take(8)),round=uint(take(8)),parent=bytesToHex(take(32));
    const id=bytesToHex(take(32)),root=bytesToHex(take(32)),gas=uint(take(8));
    if(height>=BigInt(first) || height<4n || id!==tx || take(1)[0]!==1 || take(1)[0]!==seat ||
       (height===4n && parent!=='16697a669035db6fbf83273e49c7f2b521d81875f646d579e72b5e5d3fa18404'))continue;
    const split=blockMessageSize+4627,pk=keys[seat];
    try {
      if(!ml_dsa87.verify(bytes.subarray(blockMessageSize,split),msg,pk.subarray(0,2592),{context:blockDomain}) ||
         !slh_dsa_shake_256s.verify(bytes.subarray(split),msg,pk.subarray(2592),{context:blockDomain}))continue;
    } catch { continue; }
    const shared=bytesToHex(msg.subarray(0,-1));
    const group=groups.get(shared) || {height:String(height),round:String(round),parent,root,gas:String(gas),seats:[]};
    group.seats.push(seat);
    groups.set(shared,group);
  }
  for(const group of groups.values())if(group.seats.length>=3) {
    return {...group,tx,sender:bytesToHex(wire.subarray(34,66)),recipient:(tag===10?'0x':'')+bytesToHex(wire.subarray(recipientStart,recipientEnd)),
      amount:String(uint(wire.subarray(recipientEnd,auth))),asset:wrapped?'wGH0ST':'ARQ',escrow,seats:group.seats.sort()};
  }
  throw Error('Fewer than three validators signed the same successful transfer.');
}

async function loadBlockPayment(tx) {
  const path='/v1/finality/'+tx+'/';
  const index=await json(path+'receipt.json',262144);
  if(index.height>=first){
    requireValue(index.profile==='ARQ_CAT5_BLOCK_V1'&&index.validator_count===12&&index.quorum===8,'Unexpected validator epoch.');
    return verifiedPayment(tx,index,await fetchCertificate(origin+path+'certificate.bin'));
  }
  requireValue(index.tx===tx && index.chain===trust.chain && index.profile==='ARQ_CAT5_BLOCK_V1' &&
    Number.isSafeInteger(index.height) && index.height>=4, 'Invalid block proof index.');
  const [roster,wire,packets]=await Promise.all([json('/cat5/'+pilotTx+'/roster.json',40000),
    load(path+'envelope.bin',60000),Promise.allSettled([0,1,2,3].map(async seat=>({
      seat,bytes:await load(path+seat+'.vote',blockVoteSize)})))]);
  const receipt=verifyBlockPayment(tx,roster,packets.filter(p=>p.status==='fulfilled').map(p=>p.value),wire);
  requireValue(receipt.height===String(index.height),'Certificate height mismatch.');
  return receipt;
}
export async function verifyPayment(tx){
  requireValue(/^[0-9a-f]{64}$/.test(tx),'Enter the 64-character transaction ID.');
  if(tx!==pilotTx)return loadBlockPayment(tx);
  const path='/cat5/'+tx+'/';
  const index=await json(path+'receipt.json',2048);
  requireValue(index.tx===tx && index.chain===trust.chain && index.height===trust.height && Array.isArray(index.seats) &&
    index.seats.length>=3 && index.seats.length<=4 && new Set(index.seats).size===index.seats.length &&
    index.seats.every(s=>Number.isInteger(s)&&s>=0&&s<4),'Invalid payment proof index.');
  const [roster,wire,records]=await Promise.all([json(path+'roster.json',40000),load(path+'payment.arqtx',60000),
    Promise.all(index.seats.map(async seat=>({seat,bytes:await load(path+seat+'.vote',voteSize)})))]);
  return verifyEvidence(tx,roster,records,wire);
}
