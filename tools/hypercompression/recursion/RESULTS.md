# Recursive STARK results · local ARQ snapshot

The proof verifies continuity and signer mask checks over a fixed summary of heights 95,515–105,114. It does not verify the original signature algorithms or replay ARQ state transitions. The native audit remains mandatory. We did not demonstrate 10,000× compression of Category 5 verification.

| Measurement | Result |
|---|---:|
| Source bytes audited natively | 3,031,816,644 |
| Native paired votes | 77,986 |
| Native audit and witness preparation | 133.92 s |
| Guest input, 9,600 rows × 128 bytes | 1,228,800 bytes |
| Segments / cycles | 12 / 6,291,456 |
| Recursive seal | 222,668 bytes |
| Complete binary receipt | 223,458 bytes |
| Guest input / receipt | 5.50× |
| Archive size / receipt, for scale only | 13,568× |
| Elapsed proving including pause and throttling | 1,140.80 s |
| Initial and independent reload receipt checks | 15.64 ms / 20.50 ms |

The guest image remained unchanged when the host was rebuilt with the explicit input hash pin. Negative tests rejected an altered seal, truncated receipt and mismatched journal. Native tests rejected separate ML-DSA and SLH-DSA mutations. No deployment, funds or Bitcoin broadcast. Estimated commit/reveal fee for the binary receipt alone at 1 sat/vB is 56,437 sats with the repository fee model.

[Receipt in Base64](window.stark.b64). Decode before use. Verify its SHA-256 before loading and follow [native verification instructions](README.md).

```sh
python3 -c 'import base64,pathlib; pathlib.Path("window.stark").open("xb").write(base64.b64decode(pathlib.Path("window.stark.b64").read_bytes().strip(),validate=True))'
shasum -a 256 window.stark
```

Receipt SHA-256: `77eba9bd996d7f48bcb75bb6d72e6a15cec128ba6302abfc8006b55aa15083f6`

Guest input SHA-256: `f3cc7a82dab1cbce1c75209ed29398a3649f0254751d482d8d35d4b48af8c675`
