import { messageFor, signer } from './terms.js';

const el = id => document.getElementById(id);
const destination = () => el('recipient').value.trim().toLowerCase();
function preview() {
  try { el('message').textContent = messageFor(destination()); }
  catch { el('message').textContent = 'Enter a valid ARQ receiving address to preview.'; }
}
function render(claim) {
  if (claim.signer !== signer) throw Error('Unexpected claim configuration.');
  if (claim.status === 'open') {
    el('submit').disabled = !window.ethereum;
    el('status').textContent = window.ethereum ? 'Ready for your signature.' :
      'Open this page in the browser connected to your original depositing wallet.';
    return;
  }
  if (!['accepted','paid'].includes(claim.status)) throw Error('Unknown claim status.');
  el('claim').hidden = true;
  el('status').textContent = claim.status === 'paid' ? 'Paid 1,000 ARQ to ' + claim.recipient :
    'Signature accepted for ' + claim.recipient + '. Your 1,000 ARQ payment is awaiting treasury settlement.';
  if (claim.status === 'paid' && /^[a-f0-9]{64}$/.test(claim.tx)) {
    el('receipt').href = '/#tx/' + claim.tx; el('receipt').hidden = false;
  }
}
async function api(options) {
  const response = await fetch('/claim/api', {cache:'no-store', credentials:'omit', ...options});
  const data = await response.json();
  if (!response.ok) throw Error(data.error || 'Claim service unavailable.');
  return data;
}
el('recipient').oninput = preview;
el('claim').onsubmit = async event => {
  event.preventDefault();
  el('submit').disabled = true;
  try {
    const recipient = destination();
    const message = messageFor(recipient);
    if (el('message').textContent !== message) throw Error('Review the receiving address again.');
    const [account] = await window.ethereum.request({method:'eth_requestAccounts'});
    if (account?.toLowerCase() !== signer) throw Error('Switch your old wallet to ' + signer + ' and try again.');
    const unchanged = () => destination() === recipient && el('backup').checked;
    if (!unchanged()) throw Error('The destination changed. Review it again.');
    const bytes = Array.from(new TextEncoder().encode(message), b => b.toString(16).padStart(2,'0')).join('');
    const signature = await window.ethereum.request({method:'personal_sign', params:['0x'+bytes, account]});
    if (!unchanged()) throw Error('The destination changed. Review it again.');
    const claim = await api({method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({recipient,signature})});
    if (claim.recipient !== recipient) throw Error('Unexpected destination in claim receipt.');
    render(claim);
  } catch (error) { el('status').textContent = error.message; }
  finally { el('submit').disabled = !window.ethereum; }
};
api().then(render).catch(error => { el('status').textContent = error.message; });
