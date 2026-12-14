// Kept for existing release scripts. No EVM bridge client during maintenance.
const fs=require('node:fs'),path=require('node:path')
const dir=process.argv[2]
if(!fs.existsSync(path.join(dir,'status.css'))||fs.existsSync(path.join(dir,'evm'))||fs.existsSync(path.join(dir,'app.js')))throw Error('Expected a clean status-only bridge build.')
