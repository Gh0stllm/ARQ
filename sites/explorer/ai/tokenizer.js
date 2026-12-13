// GPT-2 byte-level BPE. The explorer decodes recorded IDs. Staging also encodes prompts.
const bytes = Array.from({length:256}, (_, n) => n);
const visible = b => b >= 33 && b <= 126 || b >= 161 && b <= 172 || b >= 174;
let replacement = 256;
const alphabet = bytes.map(b => String.fromCodePoint(visible(b) ? b : replacement++));
const inverse = new Map(alphabet.map((v, i) => [v,i]));
const pattern = /'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+/gu;
export function tokenizer({model:{vocab,merges}}) {
  const rank = new Map(merges.map((pair,i) => [pair,i]));
  const dict = [];
  for (const [word,id] of Object.entries(vocab)) dict[id] = Uint8Array.from(word, x => inverse.get(x));
  const encoder = new TextEncoder();
  function encode(text) {
    const ids = [];
    for (const match of text.matchAll(pattern)) {
      let arr = Array.from(encoder.encode(match[0]), b => alphabet[b]);
      while (arr.length > 1) {
        let best = Infinity, pair;
        for (let i = 1; i < arr.length; i++) {
          const key = arr[i-1] + ' ' + arr[i], priority = rank.get(key);
          if (priority < best) { best = priority; pair = key; }
        }
        if (!pair) break;
        const next = [];
        for (let i = 0; i < arr.length; i++) {
          if (i+1<arr.length && arr[i]+' '+arr[i+1]===pair) next.push(arr[i]+arr[++i]);
          else next.push(arr[i]);
        }
        arr = next;
      }
      for (const word of arr) ids.push(vocab[word]);
    }
    return ids;
  }
  return {encode, bytes: id => dict[id],
    decode: ids => new TextDecoder().decode(Uint8Array.from(ids.flatMap(id => [...dict[id]])))};
}
