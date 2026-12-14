# Browser-encrypted chat beta

[Qwen](https://qwen.arq.fyi/private.html) · [Gemma](https://gemma.arq.fyi/private.html) · [Phi](https://phi.arq.fyi/private.html)

The browser encrypts one question at a time. The model host decrypts the text, runs one off-chain inference and encrypts the response. Each exchange is independent. A new question clears the previous exchange. Leaving the page or choosing Clear resets the view. The private page does not read the regular chat history, write to browser storage, enqueue a public receipt, ask for payment or submit a blockchain transaction.

The model process and the service operator can see plaintext. This feature relies on the HTTPS origin for both the browser code and the public key. It cannot protect against altered site code, a compromised device or server, malicious extensions, screenshots or memory inspection. The service uses memory during inference and cannot guarantee erasure of every copy. Network metadata such as addresses and timing remain visible. There is no on-chain verification of the computation. This integration has no independent security audit.

## Wire format

1. POST an empty JSON object to `/api/sealed-key`. The model host starts a single-use helper and returns a random 24-byte ticket ID in lowercase hex and a base64 ML-KEM-1024 encapsulation key. Each service can have up to six outstanding helpers. Unused tickets expire after 20 seconds.
2. The browser encapsulates a fresh secret and hashes the UTF-8 string `ARQ_ENCRYPTED_CHAT_V1/`, the model slug, the public key and the encapsulation ciphertext in order using SHA3-256. HKDF with SHA3-256 uses that digest as salt and `request/response` as the info string. The first and last 32 bytes of its 64-byte output are separate request and response keys.
3. Each frame encodes a big-endian two-byte UTF-8 length, text and zero padding. Requests have 4096 text bytes of space and replies have 8192. The Qwen service further limits questions to 512 bytes. Each key encrypts exactly one frame with ChaCha20-Poly1305, a zero 12-byte nonce and the digest as associated data. Never reuse a ticket or a key for a second message.
4. POST the ticket ID and base64 encoding of the encapsulation ciphertext followed by the encrypted request and tag to `/api/sealed`. The server consumes the ticket atomically. The returned box contains only the base64 encrypted reply and tag. No retries or fallback to regular chat occur.

## Build and checks

From the repository root, install locked JavaScript dependencies for the UI and build the helper for the intended host. Run the protocol tests on the build machine with a native helper.

```sh
npm ci --prefix evm
npm ci --prefix ops/rabby
cargo build --release --locked -p arq-p2p --example sealed_chat
python3 -B ops/sealed/test_sealed.py
python3 -B -m unittest discover -s ops/qwen
bash ops/sealed/build.sh target/sealed-web
```

Install the matching helper at `/opt/arq-sealed/sealed_chat` and place `sealed_chat.py` beside each service's `chat.py`. Keep the code and helper root-owned. The model services need no validator keys for this route. Publish the private assets and license file to each model web root alongside the ARQ fonts and icon. Qwen also needs `mainnet.bundle.js`, which reuses the explorer's mainnet roster and vote reconciliation rules. Use the corresponding proxy locations in the Qwen and studio host templates.

## Production checks on 14 December 2026

The browser sent only the key request and a fixed-size encrypted request for each test question. Clear and reload left the message fields empty. Local storage, session storage, IndexedDB and Cache Storage stayed empty in fresh browser contexts. These checks cover the browser behavior and cannot establish what an arbitrary server operator retains.

The test question was “What is 3 plus 4? Reply with the number only.” Gemma and Phi returned “7”. Qwen returned “The answer is 6.” twice. Encryption authenticates a response without establishing its factual accuracy. No mainnet question was submitted in these checks.
