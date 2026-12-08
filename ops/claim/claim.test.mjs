import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { test } from 'node:test';
import { Wallet } from 'ethers';
import { claimServer, verifyProof } from './server.mjs';
import { messageFor } from './site/terms.js';
test('only the depositing key can reserve the single allocation, durably', async () => {
  const dir=mkdtempSync(join(tmpdir(),'arq-claim-test-'));
  const key=Wallet.createRandom(), other=Wallet.createRandom(), expected=key.address.toLowerCase();
  let s;
  async function start() {
    s=claimServer(dir,{expectedSigner:expected}); s.listen(0,'127.0.0.1'); await once(s,'listening');
    return 'http://127.0.0.1:'+s.address().port+'/claim/api';
  }
  let url=await start();
  const submit=body=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const a='ab'.repeat(32), b='bc'.repeat(32);
  const make=async (k,recipient)=>({recipient,signature:await k.signMessage(messageFor(recipient))});
  try {
    const first=await make(key,a), second=await make(key,b);
    assert.throws(()=>verifyProof(first)); // test key cannot claim the real allocation
    assert.equal((await submit(await make(other,a))).status,422);
    assert.equal((await submit({...first,recipient:b})).status,422);
    const wrongAmount=await key.signMessage(messageFor(a).replace('1,000','2,000'));
    assert.equal((await submit({recipient:a,signature:wrongAmount})).status,422);
    assert.equal((await (await fetch(url)).json()).status,'open');
    const codes=await Promise.all([first,second].map(async proof=>(await submit(proof)).status));
    assert.deepEqual([...codes].sort(),[200,409]);
    const winning=codes[0]===200?first:second;
    const duplicate=await submit(winning);assert.equal(duplicate.status,200);
    await new Promise(r=>s.close(r)); url=await start();
    const saved=await (await fetch(url)).json();
    assert.equal(saved.status,'accepted');assert.equal(saved.recipient,winning.recipient);
    verifyProof(saved,expected);
  } finally { await new Promise(r=>s.close(r)); rmSync(dir,{recursive:true}); }
});

import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { settle } from './settle.mjs';
import { chain,amount } from './site/terms.js';
test('an interrupted signed payout reconciles against the same finalized transfer', async () => {
  const dir=mkdtempSync(join(tmpdir(),'arq-settle-test-'));
  const depositor=Wallet.createRandom(), expected=depositor.address.toLowerCase();
  const treasury='8c0942e3c530e7392dc4d637bcd96b12a49f82847c1e298adeeba199a27746aa';
  const recipient='be'.repeat(32);
  const wire=Buffer.alloc(3473);
  wire.writeUInt16LE(1);wire.set(Buffer.from(chain,'hex'),2);wire.set(Buffer.from(treasury,'hex'),34);
  wire.writeBigUInt64LE(70000n,90);wire.writeBigUInt64LE(1n,98);wire[114]=1;wire[163]=1;
  wire.set(Buffer.from(recipient,'hex'),115);wire.writeBigUInt64LE(BigInt(amount),147);
  const file=join(dir,'input'),tx=createHash('sha3-256').update(wire).digest('hex');
  let committed=false,posts=0;
  const net=async (url,options)=>{
    if(options?.method==='POST'){
      assert.deepEqual(options.body,wire);
      assert(fs.existsSync(join(dir,'payout.json')));
      posts++;committed=true;throw Error('Connection closed after commit');
    }
    assert(url.endsWith('/'+tx));
    return committed? Response.json({tx,chain,action:'transfer',sender:treasury,recipient,amount,success:true,votes:4,height:123}):new Response(null,{status:404});
  };
  try {
    fs.writeFileSync(join(dir,'proof.json'),JSON.stringify({recipient,signature:await depositor.signMessage(messageFor(recipient))}));
    const wrong=Buffer.from(wire);wrong[147]^=1;fs.writeFileSync(file,wrong);
    await assert.rejects(settle(dir,file,net,expected),/differs/);assert(!fs.existsSync(join(dir,'payout.json')));
    fs.writeFileSync(file,wire);
    await assert.rejects(settle(dir,file,net,expected),/closed/);
    assert(!fs.existsSync(join(dir,'paid.json')));
    await settle(dir,undefined,net,expected);
    assert.equal(JSON.parse(fs.readFileSync(join(dir,'paid.json'))).tx,tx);assert.equal(posts,1);
  } finally {rmSync(dir,{recursive:true});}
});
