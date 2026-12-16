# Helix v12 · Dedicated signature circuit research

This experiment targets the WOTS+ chains inside ARQ’s SLH-DSA-SHAKE-256s verifier. It uses a dedicated Plonky3 Keccak AIR with a verifier-generated fixed schedule, independent of the v11 RISC Zero receipts. This is a component proof. It cannot attest to a complete block, the historical archive or Category 5 proof security.

The first public fixture comes from height 100,000, first paired vote, layer zero. capture.py runs a disposable instrumented copy of the v11 native verifier against the pinned historical commit and handover. It exports eight layers per vote, 4,385 bytes each. The fixture contains the seat, public seed, address, input node, 67 signature elements and corresponding endpoints. None of the private signing material is required.

The verifier derives all 64 digits, three checksum digits and the complete sequence of big-endian addresses. It checks zero-step chains directly. For every active permutation it fixes the 200-byte state outside the carried node, including SHAKE padding and zero capacity. It enforces the starting node, the first 32 output bytes at every link and the last output against the expected endpoint. The schedule is committed as preprocessed columns. Padded rows do not count as chain steps.

This uses the Plonky3 benchmark configuration with SHA-256, BabyBear and a degree-four extension. It is not a production security profile. No Category 5-equivalent STARK soundness is claimed. These proofs cannot be substituted for v11 certificates.
