import { build } from 'esbuild';
const outdir = process.argv[2];
if (!outdir) throw Error('Provide a release directory.');
await build({entryPoints:{server:'start.mjs',settle:'settle-cli.mjs'},outdir,platform:'node',format:'cjs',target:'node18',bundle:true,outExtension:{'.js':'.cjs'},legalComments:'eof'});
