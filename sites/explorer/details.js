import {createBoard} from './participation.js'
import {gallery} from './motion.js'
import {kindOf,types,feeUnit} from './kinds.mjs'
import {payloadRecords, recordedSeats, transactionCount} from './monitor.mjs';

// Mainnet parameters: docs/launch/wallet-transfer.json; final 32 bytes of
// genesis/snapshot in docs/launch/certified-blocks-1-2.tar.gz (state/disk.rs).
const MAINNET = '72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f';
const COMMITTEE = '7baf5dd8f4a7b9cd8489f1d157a13a0589343a01cb5b0adf84208a219de8c19f';
const GENESIS_ROOT = 'e8a0674cb042f00961a62cba51fd5ab5516fd811b176d5754082b2166b94c1b4';
const isId = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);

// FIPS 202 SHA3-256, not Ethereum Keccak-256 (different suffix).
// WebCrypto does not consistently provide SHA3-256 in browsers.
const RC = '1 8082 800000000000808a 8000000080008000 808b 80000001 8000000080008081 8000000000008009 8a 88 80008009 8000000a 8000808b 800000000000008b 8000000000008089 8000000000008003 8000000000008002 8000000000000080 800a 800000008000000a 8000000080008081 8000000000008080 80000001 8000000080008008'.split(' ').map(x => BigInt('0x'+x));
const ROT = [0,1,62,28,27,36,44,6,55,20,3,10,43,25,39,41,45,15,21,8,18,2,61,56,14].map(BigInt);
const rot = (v,r) => BigInt.asUintN(64,(v << r) | (v >> (64n-r)));
function sha3(bytes) {
  const padded = new Uint8Array(Math.ceil((bytes.length + 1) / 136) * 136);
  padded.set(bytes); padded[bytes.length] = 6; padded[padded.length-1] |= 128;
  const a = Array(25).fill(0n), c = [], b = [];
  for (let start=0; start<padded.length; start+=136) {
    for (let i=0;i<136;i++) a[i>>3] ^= BigInt(padded[start+i]) << BigInt(8*(i%8));
    for (const rc of RC) {
      for (let x=0;x<5;x++) c[x] = a[x]^a[x+5]^a[x+10]^a[x+15]^a[x+20];
      for (let y=0;y<5;y++) for (let x=0;x<5;x++) {
        const i = x+5*y;
        b[y+5*((2*x+3*y)%5)] = rot(a[i]^c[(x+4)%5]^rot(c[(x+1)%5],1n),ROT[i]);
      }
      for (let y=0;y<25;y+=5) for (let x=0;x<5;x++) a[y+x] = b[y+x] ^ (~b[y+(x+1)%5] & b[y+(x+2)%5]);
      a[0] ^= rc;
    }
  }
  return Array.from({length:32},(_,i) => ((a[i>>3] >> BigInt(8*(i%8))) & 255n).toString(16).padStart(2,'0')).join('');
}
// Same inputs/order as bin/arq-local-validator/src/archive.rs::block_id.
export function deriveBlockId(block, previous) {
  const parent = block.height === 1 ? GENESIS_ROOT : previous?.height === block.height-1 && previous.chain === block.chain ? previous.root : null;
  const body = block.tx ?? block.body_id;
  if (block.chain !== MAINNET || ![parent, body, block.root].every(isId)) return null;
  const committee = block.height>=79125 ? 'ce120466255faff8830f3c03f1552696af1ebe42fce8b3016d89e60eb2a09101' : COMMITTEE;
  const hex = committee + parent + body + block.root;
  return sha3([...new TextEncoder().encode('ARQ_LOCAL_BLOCK_V1'), ...hex.match(/../g).map(v => parseInt(v,16))]);
}

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function link(text, href) {
  const a = el('a', text); a.href = href; return a;
}
function group(view, name) {
  const section = el('section', null, 'detail-group'), list = el('dl');
  section.append(el('h3', name), list); view.append(section); return list;
}
function field(list, label, value) {
  const cell = el('dd'); cell.append(value ?? 'Not reported');
  list.append(el('dt', label), cell); return cell;
}
function identifier(value, label, route) {
  if (!isId(value)) return 'Not reported';
  const box = el('span',null,'detail-id');
  const full = route ? link(value,`#${route}/${value}`) : el('code',value);
  const copy = el('button','Copy','detail-copy'); copy.type = 'button';
  copy.setAttribute('aria-label',`Copy ${label.toLowerCase()}`);
  copy.addEventListener('click',async () => {
    try { await navigator.clipboard.writeText(value); copy.textContent = 'Copied'; }
    catch { const range=document.createRange(); range.selectNodeContents(full); const sel=getSelection(); sel.removeAllRanges(); sel.addRange(range); copy.textContent='Selected'; }
  });
  box.append(full,copy); return box;
}
function evidence(view,b) {
  const list = group(view,'Validator evidence');
  field(list,'Precommits',b.votes);
  const seats = recordedSeats(b);
  if (seats.length) field(list,'Category 5 certificate seats',seats.join(', '));
  if (b.profile) field(list,'Signature profile',b.profile);
  field(list,'Evidence','Download the signed files below for independent verification.');
  if (b.archive_sha256) field(list,'Archive SHA-256',identifier(b.archive_sha256,'archive checksum'));
  if (b.height>=4) {
    const base=`/v1/blocks/${b.height}/finality/`, files=el('div',null,'detail-files');
    for (const [file,label] of [['receipt.json','Receipt JSON'],['certificate.bin','Certificate'],['envelope.bin','Envelope'],...seats.map(s=>[`${s}.vote`,`Seat ${s} vote`])]) {
      const a=link(label,base+file); a.target='_blank'; a.rel='noopener'; files.append(a);
    }
    field(list,'Proof files',files);
  }
}
function quantity(raw,asset='ARQ') {
  if (typeof raw!=='string' || !/^\d+$/.test(raw)) return 'Not reported';
  if (asset!=='ARQ' && asset!=='wGH0ST') return `${raw} base units (${asset})`;
  // Both native balances use nine decimals; never parse them as JS numbers.
  const padded=raw.padStart(10,'0');
  const whole=padded.slice(0,-9).replace(/^0+(?=\d)/,''), frac=padded.slice(-9).replace(/0+$/,'');
  return `${whole}${frac?'.'+frac:''} ${asset}`;
}
function atBlock(list,label,height) {
  field(list,label,Number.isSafeInteger(height) && height>0 ? link(`#${height}`,`#block/${height}`) : null);
}
const isEvmId=value=>/^0x(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(value);
function evmLink(id){
  return isEvmId(id)?link(id,'#evm/'+id):null;
}
function wghost(value){
  const n=BigInt(value);
  if(n%1000000000n) throw Error('Invalid EVM value');
  return quantity(String(n/1000000000n),'wGH0ST');
}
function evmRecord(view,b){
  const receipt=b.evm,t=receipt.transaction;
  const list=group(view,'ARQ EVM');
  field(list,'Ethereum hash',evmLink(receipt.transactionHash));
  field(list,'Status',Number(receipt.status)===1?'Succeeded':'Reverted');
  field(list,'From',evmLink(t.from));
  field(list,t.to?'To':'Created contract',evmLink(t.to||receipt.contractAddress));
  field(list,'Value',wghost(t.value));
  field(list,'Nonce',BigInt(t.nonce).toString());
  field(list,'Gas used',BigInt(receipt.gasUsed).toString());
  field(list,'Network fee',wghost(BigInt(receipt.gasUsed)*BigInt(receipt.effectiveGasPrice)));
  if(t.to==='0x41525101000000000000000000000000000000fc' && t.input?.startsWith('0x41525131') && t.input.length===14498){
    const payload=String.fromCharCode(...t.input.slice(10).match(/../g).map(x=>parseInt(x,16)));
    const bytes=Uint8Array.from(atob(payload),c=>c.charCodeAt(0)).slice(1952);
    field(list,'Native burn',identifier(sha3(bytes),'burn','tx'));
    field(list,'Robinhood recipient',t.from);
    field(list,'GH0ST payout',quantity(String(BigInt(t.value)/1000000000n-5981n),'wGH0ST').replace('wGH0ST','GH0ST'));
  }
}
async function showEvm(view,id,signal){
  const rpc=async(method,params=[])=>{
    const res=await fetch('/evm/rpc',{method:'POST',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)]),
      headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
    const j=await res.json();
    if(j.error||!res.ok)throw Error('RPC unavailable.');
    if(j.result==null)throw Error('Record not found.');
    return j.result;
  };
  if(await rpc('eth_chainId')!=='0x41525101')throw Error('Wrong network');
  if(id.length===42){
    const [v,n,code,policy]=await Promise.all(['eth_getBalance','eth_getTransactionCount','eth_getCode','arq_accountPolicy'].map(
      method=>rpc(method,method==='arq_accountPolicy'?[id]:[id,'latest'])));
    if(signal.aborted)return;
    const a=group(view,'ARQ EVM account');
    field(a,'Address',id);
    field(a,'Balance',wghost(v));
    field(a,'Nonce',BigInt(n).toString());
    field(a,'Account type',code!=='0x'?'Contract':policy==='protected'?'Protected':'Standard');
    field(a,'Network',link('ARQ EVM · 1095913729','https://docs.arq.fyi/#evm'));
    return;
  }
  const r=await rpc('eth_getTransactionReceipt',[id]),h=Number(r.blockNumber);
  const b=await get('blocks/'+h,signal);
  if(signal.aborted)return;
  if(b.chain!==MAINNET||b.height!==h||r.blockHash!=='0x'+b.root||b.evm?.transactionHash!==id||
    r.transactionHash!==id||b.evm.transaction.hash!==id||b.evm.status!==r.status||
    b.evm.gasUsed!==r.gasUsed||b.evm.effectiveGasPrice!==r.effectiveGasPrice||
    b.evm.from!==r.from||b.evm.to!==r.to)throw Error('RPC record does not match the requested identifier.');
  transaction(view,b,true);evidence(view,b);
}
function transaction(view,b,standalone) {
  if(b.evm)evmRecord(view,b);
  const list=group(view,'Transaction record');
  field(list,'Transaction ID',identifier(b.tx,'transaction ID',standalone?null:'tx'));
  if (standalone) atBlock(list,'Included in block',b.height);
  field(list,'Action',b.action);
  if (b.action==='gpt2-inference' && b.success && Number.isSafeInteger(b.height)) {
    field(list,'GPT-2 Small',link('Replay confirmed tokens →','#ai/runs/'+b.height));
    if (b.result_commitment) field(list,'Output commitment',identifier(b.result_commitment,'output commitment'));
  }
  field(list,'Execution',b.success===true?'Succeeded':b.success===false?'Failed':null);
  if (b.sender) field(list,'Sender',evmLink(b.sender)||identifier(b.sender,'sender','address'));
  if (b.recipient) field(list,'Recipient',evmLink(b.recipient)||identifier(b.recipient,'recipient','address'));
  if (b.amount!=null) field(list,'Amount',quantity(b.amount,b.asset));
  field(list,'Fee',quantity(b.fee,feeUnit(b)));
  if (b.proof_digest) field(list,'Proof digest',identifier(b.proof_digest,'proof digest'));
  if (b.robinhood_recipient) field(list,'Robinhood recipient',b.robinhood_recipient);
  if (standalone) field(list,'Resulting state root',identifier(b.root,'state root'));
}
function account(view,b) {
  const list=group(view,'Account snapshot');
  field(list,'Native address',identifier(b.address,'address'));
  field(list,'Balance',quantity(b.balance));
  if (b.wrapped_balance!=null) field(list,'Wrapped balance',quantity(b.wrapped_balance,'wGH0ST'));
  field(list,'Registration',b.registered===true?'Registered':b.registered===false?'Not registered':null);
  field(list,'Nonce',b.nonce); field(list,'Version',b.version);
  atBlock(list,'At block',b.height);
  field(list,'State root',identifier(b.root,'state root'));
}
async function get(path, signal) {
  const response = await fetch('/v1/'+path, {signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),cache:'no-store'});
  if (!response.ok) throw new Error(response.status===404?'Record not found.':'RPC unavailable. Please retry.');
  return response.json();
}
function renderBlock(view,b,signal) {
  const type=kindOf(b)
  const controls=el('div',null,'detail-tools')
  const play=el('button','▷  '+types[type][0]+' animation')
  play.onclick=()=>gallery(type,b)
  play.style.color=types[type][1]
  if(b.height>1)controls.append(link('← #'+(b.height-1),'#block/'+(b.height-1)))
  controls.append(play)
  if(b.height<Number(document.querySelector('#tip').textContent))controls.append(link('#'+(b.height+1)+' →','#block/'+(b.height+1)))
  view.append(controls)
  if(b.height>=79125){
    const panel=el('div',null,'detail-board')
    view.append(panel)
    createBoard(panel)(b)
  }
  const list=group(view,'Block record');
  const cell=field(list,'Block hash (derived)','Deriving from parent state…');
  // Resolve the optional parent independently: an unavailable parent must not hide the block.
  const fillHash=prev=>{
    if (signal.aborted) return;
    const id=deriveBlockId(b,prev);
    cell.replaceChildren(id ? identifier(id,'block hash') : 'Unavailable — required derivation inputs are missing.');
    if (id) cell.append(el('small','SHA3-256 of the validator block record. Computed here, not returned by the RPC.','detail-note'));
  };
  if (b.height===1 || b.chain!==MAINNET) fillHash(null);
  else get('blocks/'+(b.height-1),signal).then(fillHash,()=>fillHash(null));
  field(list,'State root',identifier(b.root,'state root'));
  if (b.body_id) field(list,'Body ID',identifier(b.body_id,'body ID'));
  if (Number.isFinite(b.proposed_at_unix)) field(list,'Proposed (local)',new Date(b.proposed_at_unix*1000).toLocaleString());
  const count = transactionCount(b), records=payloadRecords(b);
  field(list,'Activity',count===null?null:`${count} transaction${count===1?'':'s'}`);
  if (records.length===1 && records[0]===b) transaction(view,b,false);
  else {
    field(list,'Fee',quantity(b.fee,feeUnit(b)));
    if (records.length || count!==0) {
      const items=group(view,'Individual transactions');
      for(const record of records) field(items,'Transaction ID',identifier(record.tx,'transaction ID','tx'));
      if (!records.length || (count!==null && records.length<count)) field(items,'Availability','Individual transaction records missing from the RPC response.');
    }
  }
  const execution=b.qwen_execution
  if(execution && isId(execution.model)){
    const q=group(view,execution.kind==='archive'?'Qwen · Model archive':'Qwen · On-chain inference')
    field(q,'Model SHA-256',identifier(execution.model,'model digest'))
    if(execution.kind==='archive'){
      field(q,'Model part',link((execution.part+1)+' / '+execution.parts+' ↗','/qwen/runs.html#model'))
      field(q,'Part SHA3-256',identifier(execution.sha3,'part digest'))
    }else if(isId(execution.request)){
      field(q,'Run',link('Tokens '+(execution.cursor+1)+'–'+(execution.cursor+execution.count)+' ↗','/qwen/runs.html#'+execution.request))
      field(q,'Request',identifier(execution.request,'signed request'))
      if(execution.prompt)field(q,'Prompt IDs',execution.prompt.join(' '))
      field(q,'Output IDs',execution.tokens.join(' '))
    }
  }
  if(b.qwen && isId(b.qwen.root)){
    const q=group(view,'Qwen · Receipt batch');
    field(q,'Receipts',String(b.qwen.count));
    field(q,'Merkle root',identifier(b.qwen.root,'Qwen Merkle root'));
    for(const [i,id] of (b.qwen.receipts||[]).entries()){
      if(isId(id))field(q,'Receipt '+(i+1),link('Verify '+id.slice(0,12)+'… ↗','/qwen/#receipt/'+id));
    }
    field(q,'Verification',link('Open a signed Qwen answer ↗','/qwen/'));
  }
  if(b.action==='gpt2-inference'){
    field(list,'GPT-2',link('Inspect the confirmed run ↗','#ai/runs/'+b.height));
  }
  evidence(view,b);
}
function startDetails() {
  const view = document.getElementById('detail'); if (!view) return;
  const css=el('link'); css.rel='stylesheet'; css.href=new URL('./details.css',import.meta.url).href; document.head.append(css);
  let active;
  async function route() {
    active?.abort(); active = new AbortController(); const {signal} = active;
    const match = /^#(block|tx|address|evm)\/(.*)$/.exec(location.hash);
    if (!match) {view.hidden=true;view.replaceChildren();return;}
    const [,type,id] = match;
    view.hidden = false;
    const heading=el('h2',type==='evm'?'ARQ EVM':type==='block'?`Block #${id}`:type==='tx'?'Transaction':'Address');
    const bar=el('div',null,'detail-bar'); bar.append(el('span','Chain explorer'),link('← Live feed','#'));
    const status=el('p','Loading record…','detail-status'); status.setAttribute('role','status');
    view.replaceChildren(bar,heading,status);
    const reveal = () => requestAnimationFrame(()=>{if (!signal.aborted) {
      if (view.getBoundingClientRect().top>innerHeight/4 || view.getBoundingClientRect().bottom<0) view.scrollIntoView({block:'start',behavior:'instant'});
    }});
    heading.tabIndex=-1;heading.focus({preventScroll:true}); reveal();
    if (!((type==='block' && /^[1-9]\d{0,14}$/.test(id)) || (type==='evm'?isEvmId(id):type!=='block' && isId(id)))) {status.textContent='Invalid record identifier.';return;}
    try {
      if(type==='evm'){
        await showEvm(view,id.toLowerCase(),signal);
        status.remove();reveal();return;
      }
      const b=await get(({block:'blocks',tx:'transactions',address:'accounts'})[type]+'/'+id,signal);
      if (signal.aborted) return;
      if ((type==='block' && String(b.height)!==id) || (type==='tx' && b.tx!==id) || (type==='address' && b.address!==id)) throw new Error('RPC record does not match the requested identifier.');
      status.remove();
      if (type==='block') renderBlock(view,b,signal);
      else if (type==='tx') {transaction(view,b,true);evidence(view,b);}
      else account(view,b);
      reveal();
    } catch (err) {
      if (signal.aborted) return;
      status.textContent=['Record not found.','RPC record does not match the requested identifier.'].includes(err.message)?err.message:'RPC unavailable.';
      const retry=el('button','Retry','detail-copy'); retry.type='button';retry.addEventListener('click',route);status.append(' ',retry);
    }
  }
  window.addEventListener('hashchange',route); route();
}
if (typeof document!=='undefined') {
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',startDetails,{once:true});
  else startDetails();
}
