# Offline ARQ recursive STARK experiment

This benchmark runs on the fixed window 95515–105114. The original commits and both validator signatures remain mandatory for the native audit. No chain access, wallet, on-chain verifier or Bitcoin transaction is part of this project.

## Claim boundaries

1. The Python driver uses the native ARQ successor verifier, pinned public roster and original local files. It checks ML-DSA-87 and SLH-DSA-SHAKE-256s votes, seat membership and counts, internal parent continuity, body hashes, published checksums, signed results and a pinned SHA-512 window digest. Trust the verifier build and obtain the archive independently. This is not a VM replay or independent verification of the first parent.
2. Each verified block supplies 128 bytes. Little-endian uint32 height and signer mask, 32-byte parent and result roots, SHA-256 of the original commit, 24 zero bytes. The order and size are fixed. The host rejects inputs that disagree with the window pin.
3. The RISC Zero guest checks consecutive heights, valid 12-bit masks, at least eight set bits per block, parent links and zero padding. It commits the SHA-256 digest of those rows, boundary roots and total signer count under a fixed domain. The commit hashes are opaque in this circuit. It cannot attest that anyone actually signed or that transactions executed correctly.
4. The prover recursively compresses execution segments with the succinct option. The verifier requires a succinct STARK, correct image ID and exact journal. Development mode is disabled. No Groth16 wrapping. The receipt has its own security assumptions. Never treat it as a substitute for Category 5 authorization.

## Reproduce locally

Use the pinned Cargo lockfiles, RISC Zero Rust 1.97.0 and r0vm 3.2.0. Build the reference ai-certificate verifier from the ARQ source. Install the Python prerequisites from ../WINDOW.md. Use trusted absolute local paths for VIEW, VERIFIER, ROSTER and RECEIPT. The roster is the 31,872-byte public key file. Set RISC0_SERVER_PATH to the local r0vm binary. Configure RISC0_HOME if using a private install directory.

```sh
unset RISC0_DEV_MODE
export RISC0_PROVER=ipc
cargo build --release --locked -j 3
python3 -B negative.py "$VIEW" "$VERIFIER" "$ROSTER"
python3 -B native.py "$VIEW" "$VERIFIER" "$ROSTER" "$RECEIPT" --mode prove
python3 -B native.py "$VIEW" "$VERIFIER" "$ROSTER" "$RECEIPT" --mode verify
```

Proving requires a new output file. Only use trusted local inputs and a trusted native binary. The driver checks all votes before passing any rows to the host. The host alone is a research utility for inspecting receipts against the fixed projection. Keep large build products, witnesses and archive data outside Git.

## Interpretation

The comparison denominator for STARK compression is the guest input. A ratio using full archive bytes is only a size comparison. A genuine replacement would need a circuit constraining the original data, both signature schemes, roster and threshold checks, and a reviewed security analysis. All public results here are for this fixed dataset.
