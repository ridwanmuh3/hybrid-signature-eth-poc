# Lean 4 Formal Verification (`formal/`)

Pure Lean 4 specification and proofs (no Mathlib dependency) covering the core
properties of the published Hybrid PQC PoC within paper scope.

## Modules & Theorems

| Module | Source Covered | Verified Properties |
| --- | --- | --- |
| `HybridPQC/TLV.lean` | `apps/oracle/internal/signature/tlv.go` | `decodeTLV_sound`, `decodeTLV_non_malleable`, `decodeTLV_respects_bound`, `decodeTLV_strictly_sorted`, `decodeTLV_has_algorithm`, `decodeTLV_encodeTLV` |
| `HybridPQC/Ledger.lean` | `apps/ethereum/src/Transactions.sol` | `sendTransaction_only_oracle`, `sendTransaction_replay_impossible`, `sendTransaction_nonce_strictly_increases`, `sendTransaction_invalid_mode_rejected`, `sendTransaction_hybrid_requires_both`, `deposit_preserves_solvency`, `withdraw_preserves_solvency`, `sendTransaction_conserves_balance`, `sendTransaction_preserves_solvency`, `eip2_high_s_rejected` |
| `HybridPQC/Combinator.lean` | `apps/oracle/internal/signature/verifier.go` | `stripping_resistance`, `algorithm_binding`, `hybrid_euf_cma` |

## Scope Boundary

- Cryptographic primitives (`keccak256`, `ecrecover`, `liboqs`) are abstracted
  and linked to Go/Solidity implementations via conformance and fuzz tests.
- Cross-component key binding (`hash(pqcPub)` in the signed payload) remains a
  documented limitation of the published paper and is intentionally not altered.

## Run

```bash
cd formal && lake build
```
