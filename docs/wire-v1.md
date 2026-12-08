# ARQ transaction wire profile v1

All integers are unsigned little-endian. All tags are one byte. Identifiers and addresses are exactly 32 bytes. Variable byte strings use a u32 byte count. Fixed-width fields have no prefix. A decoder consumes the entire envelope and rejects trailing bytes, unknown tags, incorrect fixed widths, or values exceeding the applicable cap.

The header fields, in order, are version (u16, value 1), chain ID, sender address, nonce (u64), policy version (u64), expiry height (u64), gas limit (u64), and maximum fee per gas (u128). The unsigned transaction is the header followed by one action. The signed envelope appends one signature bundle. SHA3-256 of the complete envelope is the transaction ID.

A policy or signature bundle starts with its scheme tag, followed by the standardized fixed-width public keys or signatures. Scheme 1 is ML-DSA-65, scheme 2 is SLH-DSA-SHAKE-192s, and scheme 3 contains both in that order. ML key/signature widths are 1952/3309 bytes and SLH widths are 48/16224. Address derivation hashes the ASCII domain ARQ_ACCOUNT_V1 followed by the encoded initial policy.

| Action tag | Payload in wire order | Local execution |
|---|---|---|
| 0, register | policy | Active |
| 1, transfer | recipient, amount (u128) | Active |
| 2, deploy | length-prefixed code, length-prefixed constructor args, salt (32 bytes) | Active |
| 3, call | contract, value (u128), length-prefixed args | Active |
| 4, rotate | new policy, signature bundle under new policy | Active |
| 5, bond | node identity policy, consensus policy, amount (u128), identity signature bundle, consensus signature bundle | Reserved |
| 6, unbond | amount (u128) | Reserved |
| 7, submit evidence | length-prefixed evidence bytes, inner format pending consensus module | Reserved |

The prototype caps code at 512 KiB, arguments and evidence at 64 KiB each, and a complete envelope at 640 KiB. Bond encoding requires two distinct ML policies and ML proofs. Execution rejects reserved actions before applying fees or nonce changes.

For envelope authorization the standardized signer receives the ASCII bytes ARQ_TX_V1 followed by the complete unsigned transaction. The FIPS context is also ARQ_TX_V1. For rotation possession the input is ARQ_ROTATE_POP_V1 followed by the exact header, byte 4, and the encoded new policy. The FIPS context is ARQ_ROTATE_POP_V1. There are no NUL terminators. Neither input is prehashed. Every signature uses its scheme's standard pure signing API.
