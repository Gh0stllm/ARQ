// Resume the single approved deposit. Each run may only stage the pinned pilot proof.
import {Trie} from '@ethereumjs/trie';
import {encodeRlp,concat,toBeHex,getBytes,hexlify,id,toQuantity} from 'ethers';
import {encodeHeader} from './finality.mjs';
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const target=132917552, box='0xa3ef5fe23a59ffcff0deca6f89ae3403058c7f44', payer='0x8d6b11cfdf079e27c17e05cb7ea81235887691c6';
const dep='0x95d47eac83ece5718d57f994f4ea38b0b3c6061684b3c4d42da86fb4491100c5';
const eth='https://ethereum-rpc.publicnode.com',rh='https://rpc.mainnet.chain.robinhood.com',rollup='0x23a19d23e89166adedbdcb432518ab01e4272d94';
async function rpc(url,method,params){const res=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:1,jsonrpc:'2.0',method,params}),signal:AbortSignal.timeout(25000)});assert(res.ok,'RPC HTTP '+res.status);const j=await res.json();assert(!j.error,j.error?.message);return j.result;}
const q=x=>BigInt(x)?toBeHex(BigInt(x)):'0x';
function receipt(r){const v=encodeRlp([q(r.status),q(r.cumulativeGasUsed),r.logsBloom,r.logs.map(l=>[l.address,l.topics,l.data])]);return Number(r.type)?concat([toBeHex(BigInt(r.type)),v]):v;}
function save(name,value){writeFileSync(name+'.next',JSON.stringify(value));renameSync(name+'.next',name);}
async function run(){
 if(existsSync('submitted.json'))return;
 assert.equal(BigInt(await rpc(eth,'eth_chainId',[])),1n);assert.equal(BigInt(await rpc(rh,'eth_chainId',[])),4663n);
 const d=await rpc(rh,'eth_getTransactionReceipt',[dep]);assert.equal(Number(d.blockNumber),target);assert.equal(d.from.toLowerCase(),payer);assert.equal(d.to.toLowerCase(),box);
 let state=existsSync('cursor.json')?JSON.parse(readFileSync('cursor.json')):{next:26584116};
 const final=await rpc(eth,'eth_getBlockByNumber',['finalized',false]);
 while(!state.cover && state.next<=Number(final.number)){
  const end=Math.min(Number(final.number),state.next+399);
  const logs=await rpc(eth,'eth_getLogs',[{fromBlock:toQuantity(state.next),toBlock:toQuantity(end),address:rollup,topics:[id('AssertionConfirmed(bytes32,bytes32,bytes32)')]}]);
  for(const l of logs){const head=await rpc(rh,'eth_getBlockByHash',[l.data.slice(0,66),false]);state.confirmed=Number(head.number);if(state.confirmed>=target){state.cover=l;break;}}
  state.next=end+1;save('cursor.json',state);
 }
 console.log('Ethereum finalized',Number(final.number),'Robinhood confirmed',state.confirmed,'target',target);
 if(!state.cover)return;
 if(!existsSync('ready.json')){
 const l=state.cover,r=await rpc(eth,'eth_getTransactionReceipt',[l.transactionHash]);assert.equal(r.blockHash,l.blockHash);
 const list=await rpc(eth,'eth_getBlockReceipts',[r.blockNumber]),trie=new Trie();for(const x of list)await trie.put(getBytes(encodeRlp(q(x.transactionIndex))),getBytes(receipt(x)));
 const eb=await rpc(eth,'eth_getBlockByHash',[r.blockHash,false]);assert.equal(hexlify(trie.root()),eb.receiptsRoot);
 const headers=[];let hash=l.data.slice(0,66);assert(state.confirmed-target<65536);
 for(let n=state.confirmed;n>=target;n--){const h=await rpc(rh,'eth_getBlockByHash',[hash,false]);assert.equal(Number(h.number),n);assert.equal(h.hash,hash);headers.push(encodeHeader(h));if(n===target)assert.equal(h.hash,d.blockHash);hash=h.parentHash;}
 const proof={transaction_index:Number(r.transactionIndex),log_index:r.logs.findIndex(x=>x.logIndex===l.logIndex),receipt:receipt(r),nodes:(await trie.createProof(getBytes(encodeRlp(q(r.transactionIndex))))).map(x=>hexlify(x)),headers};
 save('assertion.json',{ethereum_block:r.blockHash,proof});
 execFileSync(process.execPath,[fileURLToPath(new URL('./check.mjs',import.meta.url)),'assertion.json',fileURLToPath(new URL('./fixtures/pilot-deposit-receipt.json',import.meta.url)),box],{env:{...process.env,ARQ_FINALITY_EVIDENCE:'verified.next'},stdio:'inherit'});renameSync('verified.next','ready.json');
 }
 execFileSync('/usr/bin/python3',['/opt/arq-chain/stage-deposit.py','ready.json'],{stdio:'inherit'});save('submitted.json',{deposit:dep,assertion:state.cover.transactionHash});}
await run();
