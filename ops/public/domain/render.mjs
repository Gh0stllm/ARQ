// Render the same network card for the dedicated RPC host.
import handle from './functions/arq-rpc.mjs'
const page = await handle(new Request('https://rpc.arq.fyi/'))
process.stdout.write((await page.text())
  .replace('href="/"','href="https://arq.fyi/"'))
