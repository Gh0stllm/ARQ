import { settle } from './settle.mjs';
settle('/var/lib/arq-claim', process.argv[2]).catch(e => { console.error(e.message); process.exitCode=1; });
