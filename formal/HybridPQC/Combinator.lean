/-
  HybridPQC.Combinator — Formal model of the independent hybrid signature
  combinator (Bindel et al. 2019) as implemented in
  apps/oracle/internal/signature/verifier.go.

  Cryptographic verification functions are parameterized (abstracted),
  matching the exact logical boundary where Lean 4 proves combinator
  security while conformance tests link Go/liboqs/Solidity to the model.
-/

namespace HybridPQC.Combinator

structure HybridSig (SigE SigP : Type) where
  alg   : String
  ecdsa : SigE
  pqc   : SigP

structure HybridPub (PubE PubP : Type) where
  alg   : String
  ecdsa : PubE
  pqc   : PubP

structure Scheme (Msg Addr SigE PubE SigP PubP : Type) where
  verifyECDSA : Msg → SigE → PubE → Addr → Bool
  verifyPQC   : String → Msg → SigP → PubP → Bool

def hybridPrefix : String := "Hybrid-Secp256k1-"

def verifyHybrid {Msg Addr SigE PubE SigP PubP : Type}
    (sch : Scheme Msg Addr SigE PubE SigP PubP)
    (expectedAlg : String)
    (msg : Msg)
    (sig : HybridSig SigE SigP)
    (pub : HybridPub PubE PubP)
    (sender : Addr) : Bool :=
  if sig.alg != pub.alg then false
  else if sig.alg != expectedAlg then false
  else if !expectedAlg.startsWith hybridPrefix then false
  else
    let pqcAlg := expectedAlg.drop hybridPrefix.length
    if pqcAlg.isEmpty then false
    else sch.verifyECDSA msg sig.ecdsa pub.ecdsa sender
      && sch.verifyPQC pqcAlg msg sig.pqc pub.pqc

/-- Stripping resistance: hybrid verification succeeds only when BOTH
    ECDSA and PQC component verifications succeed. -/
theorem stripping_resistance {Msg Addr SigE PubE SigP PubP : Type}
    {sch : Scheme Msg Addr SigE PubE SigP PubP}
    {expectedAlg : String} {msg : Msg}
    {sig : HybridSig SigE SigP} {pub : HybridPub PubE PubP}
    {sender : Addr}
    (h : verifyHybrid sch expectedAlg msg sig pub sender = true) :
    sch.verifyECDSA msg sig.ecdsa pub.ecdsa sender = true ∧
    sch.verifyPQC (expectedAlg.drop hybridPrefix.length) msg sig.pqc pub.pqc = true := by
  unfold verifyHybrid at h
  split at h
  · contradiction
  · split at h
    · contradiction
    · split at h
      · contradiction
      · split at h
        · contradiction
        · simpa [Bool.and_eq_true] using h

/-- Algorithm binding: hybrid verification succeeds only when both signature
    and public-key TLV blobs declare the exact verifier algorithm. -/
theorem algorithm_binding {Msg Addr SigE PubE SigP PubP : Type}
    {sch : Scheme Msg Addr SigE PubE SigP PubP}
    {expectedAlg : String} {msg : Msg}
    {sig : HybridSig SigE SigP} {pub : HybridPub PubE PubP}
    {sender : Addr}
    (h : verifyHybrid sch expectedAlg msg sig pub sender = true) :
    sig.alg = expectedAlg ∧ pub.alg = expectedAlg := by
  unfold verifyHybrid at h
  split at h
  · contradiction
  · rename_i hEq
    split at h
    · contradiction
    · rename_i hAlg
      have h1 : sig.alg = pub.alg := by simpa [bne_iff_ne] using hEq
      have h2 : sig.alg = expectedAlg := by simpa [bne_iff_ne] using hAlg
      exact ⟨h2, h1.symm.trans h2⟩

/-- Symbolic "at least one component secure" theorem (Bindel et al. 2019):
    if an adversary cannot forge a valid ECDSA signature OR cannot forge a
    valid PQC signature for `msg`, they cannot forge a valid hybrid signature. -/
theorem hybrid_euf_cma {Msg Addr SigE PubE SigP PubP : Type}
    (sch : Scheme Msg Addr SigE PubE SigP PubP)
    (expectedAlg : String)
    (msg : Msg)
    (pub : HybridPub PubE PubP)
    (sender : Addr)
    (queried : HybridSig SigE SigP → Prop)
    (hNoForge :
      (∀ se, ¬(sch.verifyECDSA msg se pub.ecdsa sender = true ∧ ∀ q, queried q → q.ecdsa ≠ se)) ∨
      (∀ sp, ¬(sch.verifyPQC (expectedAlg.drop hybridPrefix.length) msg sp pub.pqc = true ∧
               ∀ q, queried q → q.pqc ≠ sp)))
    (sig : HybridSig SigE SigP)
    (hFreshE : ∀ q, queried q → q.ecdsa ≠ sig.ecdsa)
    (hFreshP : ∀ q, queried q → q.pqc ≠ sig.pqc) :
    verifyHybrid sch expectedAlg msg sig pub sender = false := by
  cases hV : verifyHybrid sch expectedAlg msg sig pub sender
  · rfl
  · exfalso
    obtain ⟨hE, hP⟩ := stripping_resistance hV
    cases hNoForge with
    | inl hNoE => exact hNoE sig.ecdsa ⟨hE, hFreshE⟩
    | inr hNoP => exact hNoP sig.pqc ⟨hP, hFreshP⟩

end HybridPQC.Combinator
