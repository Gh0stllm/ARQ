// Run with Node 22+ after packaging. No network calls or wallet required.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {tokenizer} from '../explorer/ai/tokenizer.js';

const read = path => readFileSync(new URL('../explorer/ai/'+path, import.meta.url));
const model = '2265cc7a0f4566ea9eed2abe419fbb594c757515a73c88eab582b7081478d4e1';
const test = JSON.parse(read('first.json'));
const blocks = JSON.parse(read('archive.json'));
const codec = tokenizer(JSON.parse(read('tokenizer.json')));
assert.deepEqual(codec.encode(test.input), test.tokens);
assert.equal(codec.decode(test.generated_ids), test.generated_text);
for (const s of ['Hello, World!', 'こんにちは', '💛 ARQ', "we're  on\nchain"]) {
  assert.equal(codec.decode(codec.encode(s)), s);
}
const wasm = await WebAssembly.compile(read('engine.wasm'));
async function engine(tamper) {
  const {exports:core} = await WebAssembly.instantiate(wasm);
  const start = core.allocate();
  let offset = 0;
  for (const {height} of blocks.slice(1)) {
    const b = read(model+'/'+height+'.bin');
    new Uint8Array(core.memory.buffer,start+offset,b.length).set(b);
    offset+=b.length;
  }
  assert.equal(offset,127716426);
  if (tamper) new Uint8Array(core.memory.buffer)[start+70000]^=1;
  assert.equal(core.verify(),tamper?0:1);
  return core;
}
await engine(true);
const core=await engine(false);
for(let repeat=0;repeat<2;repeat++){
  core.reset();
  let token=test.tokens.at(-1);
  for(const item of test.tokens.slice(0,-1)) assert.ok(core.advance(item,0));
  for(const {next_token,logits_sha3} of test.logits){
    const ptr=core.advance(token,1);
    const scores=new Int32Array(core.memory.buffer,ptr,50257);
    const bytes=Buffer.alloc(scores.length*4);
    token=0;
    for(const [i,score] of scores.entries()){
      bytes.writeInt32BE(score,4*i);
      if(score>scores[token])token=i;
    }
    assert.equal(token,next_token);
    assert.equal(createHash('sha3-256').update(bytes).digest('hex'),logits_sha3);
  }
}
console.log('Passed: corrupted image rejected, BPE round trips, block 59260 tokens and score digests, reset.');
