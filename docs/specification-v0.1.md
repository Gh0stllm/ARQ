**ARQ — standalone post-quantum Layer 1, specification v0.1**

ARQ stands for **Authorization, Rotation, and Quorums**.

ARQ is a standalone Layer 1 in the GH0ST ecosystem. Its target protocol uses Rust, native PoS consensus, deterministic WASM execution, and its own genesis and network. ARQ validators determine finality independently. The planned GH0ST checkpoint publisher records finalized ARQ history on Robinhood Chain after consensus.

This document describes the target protocol. The [implementation status and local commands](../README.md) cover the wallet, ledger, WASM runtime, and four-process development network. The [staging report](contabo-stress-2026-12-07.json) records private, single-host measurements.

**1. Architecture**

| Component | Design |
|---|---|
| Accounts | Native accounts with persistent addresses and replaceable authorization policies |
| Consensus | Stake-weighted propose → prevote → precommit BFT |
| Execution | Sequential, deterministic WASM execution using pinned `wasmi` |
| State | SHA3-256 authenticated state tree; atomic committed-state storage |
| Networking | ML-DSA identities; authenticated X25519 + ML-KEM sessions |
| Contracts | Rust SDK targeting `wasm32-unknown-unknown` |
| Fees | Deterministic charges for execution, signatures, bandwidth and storage |
| Administration | No privileged mint, pause, upgrade or recovery key |
| Initial network | Four validator processes with separate keys and databases |

Four validators on Contabo provide a functional testnet, **not four independent operators**. Public decentralization requires independently controlled machines and stake.

“No reorgs” means **committed blocks do not revert while the consensus security assumptions hold**. It is not an unconditional guarantee against a compromised supermajority.

**2. Cryptography**

| Purpose | Algorithm | Public key | Signature/ciphertext | Security |
|---|---|---:|---:|---|
| Default accounts and validator votes | ML-DSA-65 | 1,952 B | 3,309 B signature | NIST category 3 |
| Proposed hash-based fallback | SLH-DSA-SHAKE-192s | 48 B | 16,224 B signature | NIST category 3 |
| Hybrid account policy | Both signatures required | 2,000 B combined | 19,533 B combined | Authorization survives failure of either signature family, subject to composition assumptions |
| PQ key establishment | ML-KEM-768 | 1,184 B | 1,088 B ciphertext | NIST category 3 |
| Classical handshake component | X25519 | 32 B | 32 B shared secret | Not independently PQ-resistant |
| Transport encryption | ChaCha20-Poly1305 | 32 B symmetric key | 16 B authentication tag | Symmetric AEAD |
| Protocol hashing | SHA3-256 | — | 32 B digest | See qualification below |

Sizes follow FIPS 203, 204 and 205. Category 3 does **not** mean “192 bits of quantum security.” [nvlpubs.nist.gov](https://nvlpubs.nist.gov/nistpubs/fips/NIST.FIPS.204.pdf?utm_source=chatgpt.com#page=26)

Use `fips204`, `fips205`, `ml-kem`, and established Rust implementations of X25519, AEAD and KDFs. Pin dependencies and toolchains. Standards compliance does not establish that a particular crate—or our integration—is audited. These crates document implementations of the requested standards. [Rust](https://docs.rs/fips204/latest/fips204/?utm_source=chatgpt.com)

Important boundaries:

- SHA3-256 has idealized generic quantum preimage work around \(2^{128}\), but collision work around \(2^{85.3}\). **The entire chain must not be advertised as having category-3 security merely because its signatures do.**
- SHA3-256 applies to protocol hashes. We do not replace the internal hashes specified by ML-DSA, ML-KEM or SLH-DSA.
- X25519 is permitted by your hybrid requirement; ECDSA is absent from protocol authentication.
- SLH fallback protects accounts configured to use it. It does not automatically rescue ML-DSA-only validator identities if lattice signatures fail.

**3. Accounts and key rotation**

Initial account address:

```text
address = SHA3-256(
    "ARQ_ACCOUNT_V1" ||
    canonical(initial_authorization_policy)
)
```

The policy includes algorithm identifiers and public keys. Addresses remain 32 bytes.

On-chain account record:

```text
address
balance: u128
nonce: u64
policy_version: u64
authorization_policy
```

Supported policies:

```text
ML_DSA_65(key)
SLH_DSA_SHAKE_192S(key)
BOTH(ml_dsa_key, slh_dsa_key)
```

Rotation requires authorization under the **current** policy and proof of possession under the new policy. It increments `policy_version`; the address remains unchanged.

Fallback means an explicitly configured policy, **not accepting SLH whenever ML-DSA verification fails**. That would create a downgrade path.

Minerva already supports address-preserving key rotation; our distinction is native multi-algorithm authorization and explicit AND policies. [Minerva](https://minervachain.org/accounts/?utm_source=chatgpt.com)

**4. Transaction format**

Use a versioned canonical binary encoding: fixed-width little-endian integers, bounded length-prefixed byte strings, explicit enum tags, and rejection of trailing or noncanonical data.

```text
UnsignedTransaction {
    format_version: u16,
    chain_id: [u8; 32],
    sender: [u8; 32],
    nonce: u64,
    policy_version: u64,
    expiry_height: u64,
    gas_limit: u64,
    max_fee_per_gas: u128,
    action: Action,
}

Action =
    RegisterAccount(policy)
  | Transfer(recipient, amount)
  | Deploy(wasm_code, constructor_args, salt)
  | Call(contract, value, args)
  | RotatePolicy(new_policy, new_key_proofs)
  | Bond(validator_identity, consensus_key, amount, possession_proofs)
  | Unbond(amount)
  | SubmitEvidence(evidence)

SignedTransaction {
    unsigned_transaction,
    authorization_signatures,
}
```

Signing input:

```text
"ARQ_TX_V1" || canonical(UnsignedTransaction)
```

Use the standardized signing APIs and fixed contexts; do not invent a signature prehash variant. Transaction IDs hash the complete canonical envelope. Nonce enforcement prevents differently randomized signatures from executing the same transaction twice.

Registered accounts reference public keys in state instead of retransmitting them. Thus a normal ML-DSA transfer carries a **3,309-byte signature plus its envelope**, avoiding 1,952 bytes of repeated public key material. Exact total size will be measured from the encoder.

Account registration supplies its initial keys, proves possession and pays from a prefunded derived address.

Validation order:

1. Check encoding, sizes, chain ID and expiry.
2. Load account; check nonce, policy version and fee affordability.
3. Verify every signature required by its policy.
4. Reserve maximum fees.
5. Execute deterministically.
6. Commit effects or revert execution effects; charge consumed gas.

Repeat authorization during block validation. Mempool acceptance is never sufficient evidence.

**5. Consensus and staking**

Validator voting power is bonded stake. The active set is fixed within each epoch; finalized staking changes determine a future epoch’s set.

For total active voting power \(W\), quorum requires:

\[
3 \times \text{signed voting power} > 2W
\]

Four equally weighted validators therefore require three signatures.

Each signed vote binds:

```text
chain_id, validator_set_hash, height, round,
vote_type, block_id_or_nil
```

Consensus rules:

- Deterministic stake-weighted proposer rotation.
- Validate the entire block before prevoting it.
- Maintain `locked_block`, `locked_round`, `valid_block` and `valid_round`.
- Change locks only under the specified higher-round quorum proof.
- Precommit only after the corresponding valid prevote quorum.
- Commit on a greater-than-two-thirds precommit certificate for one block at one round.
- Timeouts advance rounds; timeouts never authorize a conflicting commit.

These lock and round-change rules are essential parts of Tendermint-style consensus, not optional additions to a three-message voting loop. [Tendermint Core](https://docs.tendermint.com/master/spec/consensus/consensus.html?utm_source=chatgpt.com)

**Safety:** less than one-third Byzantine voting power.

**Liveness:** sufficient honest voting power online after network delays become bounded. A partition may halt the chain.

**Initial target:** seconds-scale finality under healthy conditions. Timeout values and achieved latency remain benchmark results, not promises.

Persist signing decisions **before releasing signatures**. Restarting or restoring a validator must not permit conflicting votes.

Double-sign evidence comprises two valid, distinct votes from the same validator for the same chain, height, round and vote type. Verification uses the historical validator set. Slash once per offense and remove the validator through deterministic rules.

Slashing percentage, epoch length, evidence window and unbonding duration remain explicit economic parameters. Unbonding must exceed the accepted evidence window.

PoS also requires a **weak-subjectivity bootstrap policy**: old compromised validator keys can fabricate a historical alternative. New or long-offline nodes need a sufficiently recent independently obtained checkpoint. No admin key is required, but this trust assumption cannot be omitted.

**6. P2P transport**

Every node has an ML-DSA identity distinct from its validator voting key.

The handshake must bind:

```text
protocol version and cipher suite
chain ID
both node identities
initiator/responder roles
fresh nonces
ephemeral X25519 public keys
ephemeral ML-KEM public key and ciphertext
```

Both parties authenticate the transcript with ML-DSA. An established KDF combines both shared secrets and the transcript into separate directional traffic keys, followed by explicit key confirmation.

Required properties:

- No classical-only negotiation fallback.
- Reject invalid lengths and all-zero X25519 results.
- Unique AEAD nonces with directional sequence counters.
- Bounded records, handshake deadlines and connection limits.
- Ephemeral-key deletion and periodic session renewal.
- PQ-signed peer records; bootstrap identities pinned by hash.
- No application messages before authentication finishes.

Using vetted primitives does **not** make a newly composed handshake vetted. The exact transcript and key schedule require dedicated review before production.

Wallet RPC authentication and light-client proof verification must also be covered by the PQ boundary. Ordinary HTTPS alone does not justify an end-to-end PQ transport claim.

**7. WASM contracts**

Use `wasmi` with a protocol-pinned engine version and instruction schedule. Its runtime supports host integration; our metering and determinism restrictions remain consensus-critical implementation work. [Rust](https://docs.rs/wasmi/latest/wasmi/?utm_source=chatgpt.com)

Contracts export:

```rust
extern "C" fn arq_main() -> i32;
```

Imports use namespace `arq_v1`:

| Host function | Semantics |
|---|---|
| `read_args(dst, capacity) -> i32` | Copy call arguments; return length/status |
| `write_result(ptr, len) -> i32` | Set bounded return bytes |
| `storage_load(key_ptr, value_ptr) -> i32` | Read 32-byte slot |
| `storage_store(key_ptr, value_ptr) -> i32` | Write 32-byte slot |
| `msg_sender(out_ptr)` | Write 32-byte immediate caller |
| `msg_value(out_ptr)` | Write 16-byte little-endian amount |
| `emit_log(topics_ptr, count, data_ptr, len) -> i32` | Emit bounded event |
| `call_contract(addr_ptr, value_ptr, args_ptr, len, gas) -> i32` | Execute nested call |
| `return_data_size() -> i32` | Obtain nested-call result length |
| `read_return_data(dst, capacity) -> i32` | Copy nested-call result |
| `pq_verify(algorithm, pk_ptr, pk_len, msg_ptr, msg_len, sig_ptr, sig_len) -> i32` | Verify a supported PQ signature |

Every pointer range is checked before access. Charge host gas before expensive work.

Deterministic restrictions:

- No WASI, filesystem, network, host clock or host randomness.
- Initially reject floating-point operations, SIMD and threads.
- Bound memory, stack, code size, tables, events and call depth.
- Use checked arithmetic for balances and fees.
- Share one transaction gas budget across nested calls.
- Roll back storage, transfers and events on trap or revert.
- Retain transaction nonce consumption and gas charges after valid execution fails.

Fuel alone does not meter native crypto, storage or memory-copy work. Those need explicit charges.

This is **Stylus-like**, not binary-compatible with Arbitrum Stylus or EVM contracts.

**8. Fees and resource limits**

Define:

\[
G = G_{\mathrm{base}}
  + G_{\mathrm{bytes}}
  + G_{\mathrm{authorization}}
  + G_{\mathrm{WASM}}
  + G_{\mathrm{host}}
  + G_{\mathrm{storage}}
\]

Each algorithm receives its own measured authorization cost. Hybrid policies pay for both verifications.

Consensus uses a fixed, versioned schedule—not wall-clock measurements during execution. Calibration happens offline on published reference hardware.

Independently cap:

- Block bytes.
- Total gas.
- Signature verification workload.
- State growth.
- Evidence and consensus-message sizes.

This prevents cheap byte-heavy or verification-heavy transactions from exploiting a single-dimensional gas limit.

Base-fee adjustment, fee distribution, issuance and storage economics must be specified before any public-value launch. Prototype values will be explicitly labeled test parameters.

**9. Threat model**

| Threat | Required mitigation / remaining limitation |
|---|---|
| Quantum attacks on classical signatures | No ECDSA authorization or validator identity |
| Harvest-now, decrypt-later | Authenticated hybrid key establishment |
| ML-DSA cryptanalytic failure | SLH-only/AND accounts help; ML-DSA-only consensus remains exposed |
| Replay or policy downgrade | Chain ID, nonce, expiry, policy version, strict policy verification |
| Byzantine validators | Quorum certificates, locking and evidence-based slashing |
| Validator restart double-signing | Durable signing journal; fail closed on inconsistent state |
| Long-range PoS attack | Unbonding policy and weak-subjectivity checkpoints |
| Network partition | Preserve safety; permit loss of availability |
| Signature-verification DoS | Early limits, bounded queues and verification budgets |
| Malicious WASM | Validation, fuel, host charges and atomic rollback |
| State-sync forgery | Verify checkpoint, certificates and reconstructed state root |
| Stolen wallet key | Rotation helps before theft; no magical recovery after compromise |
| Supply-chain or side-channel compromise | Dependency review, reproducible builds, zeroization and operational isolation |
| Classical bridge compromise | No bridge in the initial protocol |

A future bridge needs its own security specification. PQ guardians alone cannot make a classical destination chain quantum-resistant.

**10. Comparison with Minerva**

Minerva’s own documentation confirms classical networking, an unimplemented PQ-networking design, incomplete verification coverage and no independent audit. Its roadmap also acknowledges variable block times and concentrated bridge custody. Some pages lag mainnet, so “exactly two total nodes” is not an independently established network census. [Minerva](https://minervachain.org/docs/pq-networking/?utm_source=chatgpt.com)

| Area | Minerva, published position | ARQ proposed design |
|---|---|---|
| Account signatures | ML-DSA-65 | ML-DSA, standardized SLH, optional AND policy |
| Rotation | Already supported | Supported natively; not a novel advantage |
| Node identity and transport | Classical; PQ upgrade designed | PQ identity and mandatory hybrid sessions from genesis |
| Ordering | Ethash PoW | Stake-weighted BFT with explicit finality |
| Failure tradeoff | Probabilistic settlement | Deterministic finality under assumptions; can halt |
| Transaction bandwidth | About 5.4 KB before calldata | Registered keys omitted from normal transactions |
| Signature pricing | Flat 250,000 gas placeholder | Algorithm-specific measured schedule |
| Contracts | EVM ecosystem | Rust/WASM; smaller ecosystem and no automatic EVM compatibility |
| Bridge control | Classical remote guardians and single-key administration | No privileged protocol control; no initial bridge |
| Decentralization | Operator concentration acknowledged | Four-process prototype still centralized; independent operators required |
| Audit evidence | No independent audit published | Also unaudited until audits actually occur |
| Performance | No verified benchmark established here | No TPS claim until reproducible measurements |

Minerva’s published transaction size and verification fee are explicitly documented. [Minerva](https://minervachain.org/build/?utm_source=chatgpt.com)

**11. Implementation sequence**

| Step | Deliverable | Acceptance gate |
|---|---|---|
| 1 | Standalone Rust workspace and normative wire formats | Canonical encoding vectors; malformed-input rejection |
| 2 | Crypto adapters and CLI wallet | FIPS vectors; wrong-key/message/context rejection; rotation and hybrid tests |
| 3 | Ledger, fees and authenticated state | Supply conservation; atomic recovery; deterministic roots |
| 4 | Consensus simulator | Faulty proposer, partitions, delayed votes and lock-change tests |
| 5 | Durable validator signer and staking | Restart safety; equivocation evidence; historical-set verification |
| 6 | Authenticated encrypted P2P | Tampering, replay, downgrade and key-confirmation tests |
| 7 | WASM runtime, SDK and contracts | Metering, trap rollback, bounds and nested-call tests |
| 8 | Four-node testnet | Transfers, deploy/call, rotation, restart and catch-up |
| 9 | Contabo staging | Separate services and resource limits; existing GL3 unaffected |
| 10 | Reproducible benchmarks | Raw data, hardware, commit, workload and fault conditions |
| 11 | Production hardening | Independent crypto/consensus audits, fuzzing, multi-operator trials |

Planned workspace:

```text
arq-chain/Cargo.toml
arq-chain/crates/{types,crypto,state,consensus,p2p,vm,rpc}/
arq-chain/bin/{arq-node,arq-wallet}/
arq-chain/sdk/
arq-chain/contracts/{counter,pq-auth}/
arq-chain/tests/{integration,byzantine,recovery}/
arq-chain/scripts/
arq-chain/docs/
```

Build, test, contract and local-network commands followed by planned fault and benchmark scripts:

```bash
cargo build --locked --release --workspace
cargo test --locked --workspace
rustup target add wasm32-unknown-unknown
cargo build --release --target wasm32-unknown-unknown -p arq-counter
./scripts/testnet-local.sh --validators 4
./scripts/testnet-faults.sh
./scripts/benchmark.sh
```

Benchmark finalized TPS, p50/p95/p99 finality, transaction sizes, CPU, memory, bandwidth, state growth and recovery time. Include ML-DSA, SLH and hybrid transactions separately. A single-host result must not be presented as WAN performance.

**Contabo status:** staging is planned. Current access and spare capacity have not been verified.

The principal design constraint to retain is that **SHA3-256 and ML-DSA-only consensus limit the broader security claim**. Improving either beyond your fixed choices would require your approval; this specification does not silently change them.
