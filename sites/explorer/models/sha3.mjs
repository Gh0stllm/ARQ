// FIPS 202 SHA3-256, not Ethereum Keccak-256 (different suffix).
// WebCrypto does not consistently provide SHA3-256 in browsers.
const RC = '1 8082 800000000000808a 8000000080008000 808b 80000001 8000000080008081 8000000000008009 8a 88 80008009 8000000a 8000808b 800000000000008b 8000000000008089 8000000000008003 8000000000008002 8000000000000080 800a 800000008000000a 8000000080008081 8000000000008080 80000001 8000000080008008'.split(' ').map(x => BigInt('0x'+x));
const ROT = [0,1,62,28,27,36,44,6,55,20,3,10,43,25,39,41,45,15,21,8,18,2,61,56,14].map(BigInt);
const rot = (v,r) => BigInt.asUintN(64,(v << r) | (v >> (64n-r)));
export function sha3(bytes) {
  const padded = new Uint8Array(Math.ceil((bytes.length + 1) / 136) * 136);
  padded.set(bytes); padded[bytes.length] = 6; padded[padded.length-1] |= 128;
  const a = Array(25).fill(0n), c = [], b = [];
  for (let start=0; start<padded.length; start+=136) {
    for (let i=0;i<136;i++) a[i>>3] ^= BigInt(padded[start+i]) << BigInt(8*(i%8));
    for (const rc of RC) {
      for (let x=0;x<5;x++) c[x] = a[x]^a[x+5]^a[x+10]^a[x+15]^a[x+20];
      for (let y=0;y<5;y++) for (let x=0;x<5;x++) {
        const i = x+5*y;
        b[y+5*((2*x+3*y)%5)] = rot(a[i]^c[(x+4)%5]^rot(c[(x+1)%5],1n),ROT[i]);
      }
      for (let y=0;y<25;y+=5) for (let x=0;x<5;x++) a[y+x] = b[y+x] ^ (~b[y+(x+1)%5] & b[y+(x+2)%5]);
      a[0] ^= rc;
    }
  }
  return Array.from({length:32},(_,i) => ((a[i>>3] >> BigInt(8*(i%8))) & 255n).toString(16).padStart(2,'0')).join('');
}
