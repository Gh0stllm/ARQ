import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
export function nativeCheck(example, args, proof) {
    const directory = process.env.ARQ_PROOF_BIN || fileURLToPath(new URL('../../target/debug/examples/', import.meta.url));
    const binary = join(directory, example);
    const run = spawnSync(binary, args, {input:JSON.stringify(proof), encoding:'utf8', timeout:30000});
    assert.equal(run.status, 0, run.error?.message || run.stderr);
    return JSON.parse(run.stdout);
}
