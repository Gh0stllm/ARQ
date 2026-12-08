export const signer = '0x8bb412eae50f7ff431c2779909cdbb531fd2791d';
export const chain = '72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f';
export const deposit = '0xe5bb3998223310c2ecd129f975fabec4e7959b579a8ebe10d9f4d5ba7223c1f1';
export const claimId = 'GL3-403-ARQ-v1';
export const amount = '1000000000000';
export function messageFor(recipient) {
  if (typeof recipient !== 'string' || !/^[a-f0-9]{64}$/.test(recipient) || /^0+$/.test(recipient))
    throw Error('Enter a native ARQ address with 64 hexadecimal characters.');
  return [
    'GH0ST migration claim at vmi3773799.contaboserver.net',
    'I claim my single allocation of 1,000 ARQ and authorize payment to the ARQ receiving address below.',
    'Claim ID: ' + claimId,
    'Original depositor: ' + signer,
    'Source: GL3 (4663001), Robinhood (4663) deposit ' + deposit,
    'Destination chain: ARQ ' + chain,
    'Amount in ARQ base units: ' + amount,
    'ARQ receiving address: ' + recipient
  ].join('\n');
}
