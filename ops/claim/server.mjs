import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { verifyMessage } from 'ethers';
import { signer, messageFor, claimId } from './site/terms.js';

export function verifyProof(proof, expectedSigner = signer) {
  const message = messageFor(proof.recipient);
  if (typeof proof.signature !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(proof.signature))
    throw Error('Expected a signature from the original depositing wallet.');
  if (verifyMessage(message, proof.signature).toLowerCase() !== expectedSigner)
    throw Error('The signature does not match the original depositor.');
}

function read(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

export function recordOnce(dir, name, data) {
  const tmp = path.join(dir, randomUUID() + '.tmp');
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(data) + '\n'); fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  try {
    fs.linkSync(tmp, path.join(dir, name));
  } catch (e) { if (e.code !== 'EEXIST') throw e; }
  finally { fs.unlinkSync(tmp); }
  const directory = fs.openSync(dir, 'r');
  try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
}

export function claimServer(dir, options = {}) {
  const expected = options.expectedSigner || signer;
  const state = () => {
    const proof = read(path.join(dir, 'proof.json'));
    const paid = read(path.join(dir, 'paid.json'));
    return {claimId, signer: expected, status: paid ? 'paid' : proof ? 'accepted' : 'open',
      ...(proof && {recipient:proof.recipient, signature:proof.signature}), ...(paid && {tx:paid.tx})};
  };
  return http.createServer(async (req, res) => {
    const reply = (code, data) => {
      res.writeHead(code, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
      res.end(JSON.stringify(data));
    };
    try {
      if (req.url !== '/claim/api') return reply(404, {error:'Unknown route.'});
      if (req.method === 'GET') return reply(200, state());
      if (req.method !== 'POST') return reply(405, {error:'Unsupported method.'});
      if (req.headers['content-type']?.split(';')[0] !== 'application/json') return reply(415, {error:'Send JSON.'});
      let body = '';
      for await (const chunk of req) {
        if (body.length + chunk.length > 1024) return reply(413, {error:'Request too large.'});
        body += chunk.toString('ascii');
      }
      let proof;
      try {
        const parsed = JSON.parse(body);
        proof = {recipient:parsed.recipient, signature:parsed.signature};
        verifyProof(proof, expected);
      } catch { return reply(422, {error:'Check the receiving address and signature from the original depositor.'}); }
      recordOnce(dir, 'proof.json', proof);
      const current = state();
      if (current.recipient !== proof.recipient) return reply(409, {error:'This allocation already has a signed destination.'});
      reply(200, current);
    } catch { reply(503, {error:'Claim service unavailable. Retry the same request.'}); }
  });
}
