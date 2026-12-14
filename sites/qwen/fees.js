// Static documentation only. Never rewrite a message, model output or receipt.
const source = 'https://github.com/Gh0stllm/ARQ/blob/release/arq-evm/evm/MAINNET.md#balances-and-fees'
export function asksAboutFees(text) {
  if (typeof text !== 'string') return false
  const q = text.toLowerCase().replace(/gh0st/g, 'ghost').replace(/[^a-z0-9]+/g, ' ')
  return /\b(arq|w?ghost|robinhood|rh|rabby)\b/.test(q) &&
    /\b(gas|fees?|execution costs?|network (?:costs?|charges?)|pays? for execution)\b/.test(q) &&
    !/\b(qwen|inference|sponsor|gpt|recovery|mnemonic|private key|seed phrase)\b/.test(q)
}

export function showFees(row, question) {
  if (!asksAboutFees(question)) return
  const note = document.createElement('aside')
  note.className = 'networkFees'
  const title = document.createElement('strong')
  title.textContent = 'ARQ reference · Network fees'
  const list = document.createElement('dl')
  for (const [network, asset] of [
    ['Robinhood Chain', 'ETH'], ['ARQ EVM', 'wGH0ST'], ['Native ARQ transfers', 'ARQ']
  ]) {
    const label = document.createElement('dt')
    const value = document.createElement('dd')
    label.textContent = network
    value.textContent = asset
    list.append(label, value)
  }
  const link = document.createElement('a')
  link.href = source
  link.textContent = 'Balances and fees ↗'
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  note.append(title, list, link)
  row.append(note)
}
