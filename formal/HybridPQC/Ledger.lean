/-
  HybridPQC.Ledger — Formal model of Transactions.sol state transitions.

  Verifies:
    - Solvency preservation (contractEth ≥ Σ balances)
    - Balance conservation on sendTransaction
    - Only-oracle authorization
    - Strict monotonic nonce replay prevention
    - Mode/signature-presence conformance
    - EIP-2 canonical low-s arithmetic property
-/

namespace HybridPQC.Ledger

abbrev Address := Nat

def update (f : Address → Nat) (k v : Address) : Address → Nat :=
  fun x => if x = k then v else f x

def sumList (f : Address → Nat) : List Address → Nat
  | []      => 0
  | a :: as => f a + sumList f as

theorem sumList_update_not_mem (f : Address → Nat) {k v : Address} :
    ∀ {xs : List Address}, k ∉ xs → sumList (update f k v) xs = sumList f xs
  | [], _ => rfl
  | a :: as, hNot => by
    have hne : a ≠ k := fun h => hNot (by simp [h])
    have hNotAs : k ∉ as := fun h => hNot (by simp [h])
    simp [sumList, update, hne, sumList_update_not_mem f hNotAs]

theorem sumList_update_mem (f : Address → Nat) {k v : Address} :
    ∀ {xs : List Address}, xs.Nodup → k ∈ xs →
      sumList (update f k v) xs + f k = sumList f xs + v
  | [], _, hMem => by simp at hMem
  | a :: as, hNodup, hMem => by
    rw [List.nodup_cons] at hNodup
    obtain ⟨hNotIn, hNodupAs⟩ := hNodup
    by_cases hak : a = k
    · subst hak
      simp [sumList, update, sumList_update_not_mem f hNotIn]
      omega
    · have hMemAs : k ∈ as := by
        simp [List.mem_cons] at hMem
        exact hMem.resolve_left (Ne.symm hak)
      have ih := sumList_update_mem f hNodupAs hMemAs
      simp [sumList, update, hak]
      omega

inductive SigningMode where
  | single
  | hybrid
  | invalid
  deriving DecidableEq, Repr

structure TxParams where
  nonce            : Nat
  sender           : Address
  receiver         : Address
  signingAlgorithm : String
  signingMode      : SigningMode
  amount           : Nat
  ecdsaSigLen      : Nat
  pqSigLen         : Nat
  deriving Repr

structure LedgerState where
  oracle      : Address
  balances    : Address → Nat
  nonces      : Address → Nat
  txCount     : Address → Nat
  contractEth : Nat

inductive ContractError where
  | onlyOracle
  | zeroAddress
  | selfTransfer
  | zeroAmount
  | lowNonce
  | insufficientBalance
  | invalidMode
  | emptyAlgorithm
  | ecdsaRequired
  | ecdsaFailed
  | pqcRequired
  | ethTransferFailed
  deriving DecidableEq, Repr

def deposit (s : LedgerState) (caller amount : Address) :
    Except ContractError LedgerState :=
  if amount = 0 then .error .zeroAmount
  else .ok { s with
    balances    := update s.balances caller (s.balances caller + amount)
    contractEth := s.contractEth + amount }

def withdraw (s : LedgerState) (caller amount : Address) :
    Except ContractError LedgerState :=
  if amount = 0 then .error .zeroAmount
  else if s.balances caller < amount then .error .insufficientBalance
  else if s.contractEth < amount then .error .ethTransferFailed
  else .ok { s with
    balances    := update s.balances caller (s.balances caller - amount)
    contractEth := s.contractEth - amount }

def sendTransaction (s : LedgerState) (caller : Address) (tx : TxParams)
    (ecdsaOk : Bool) : Except ContractError LedgerState :=
  if caller ≠ s.oracle then .error .onlyOracle
  else if tx.sender = 0 ∨ tx.receiver = 0 then .error .zeroAddress
  else if tx.sender = tx.receiver then .error .selfTransfer
  else if tx.amount = 0 then .error .zeroAmount
  else if tx.nonce ≤ s.nonces tx.sender then .error .lowNonce
  else if s.balances tx.sender < tx.amount then .error .insufficientBalance
  else match tx.signingMode with
  | .invalid => .error .invalidMode
  | mode =>
    if tx.signingAlgorithm.isEmpty then .error .emptyAlgorithm
    else
      let isEcdsaSingle := mode == .single && tx.signingAlgorithm == "ECDSA"
      let needsEcdsa := mode == .hybrid || isEcdsaSingle
      let needsPqc := mode == .hybrid || !isEcdsaSingle
      if needsEcdsa && tx.ecdsaSigLen != 65 then .error .ecdsaRequired
      else if needsEcdsa && !ecdsaOk then .error .ecdsaFailed
      else if needsPqc && tx.pqSigLen == 0 then .error .pqcRequired
      else
        let b1 := update s.balances tx.sender (s.balances tx.sender - tx.amount)
        let b2 := update b1 tx.receiver (b1 tx.receiver + tx.amount)
        .ok { s with
          balances := b2
          nonces   := update s.nonces tx.sender tx.nonce
          txCount  := update s.txCount tx.sender (s.txCount tx.sender + 1) }

def Solvency (accounts : List Address) (s : LedgerState) : Prop :=
  sumList s.balances accounts ≤ s.contractEth

/-! ## Authorization, Replay, and Conformance Properties -/

theorem sendTransaction_only_oracle {s s' : LedgerState} {caller : Address}
    {tx : TxParams} {ecdsaOk : Bool}
    (h : sendTransaction s caller tx ecdsaOk = .ok s') :
    caller = s.oracle := by
  unfold sendTransaction at h
  by_cases hc : caller ≠ s.oracle
  · simp [hc] at h
  · omega

theorem sendTransaction_replay_impossible (s : LedgerState) (caller : Address)
    (tx : TxParams) (ecdsaOk : Bool) (h : tx.nonce ≤ s.nonces tx.sender) :
    ∃ e, sendTransaction s caller tx ecdsaOk = .error e := by
  unfold sendTransaction
  split <;> try exact ⟨_, rfl⟩
  split <;> try exact ⟨_, rfl⟩
  split <;> try exact ⟨_, rfl⟩
  split <;> try exact ⟨_, rfl⟩
  simp [h]

theorem sendTransaction_nonce_strictly_increases {s s' : LedgerState}
    {caller : Address} {tx : TxParams} {ecdsaOk : Bool}
    (h : sendTransaction s caller tx ecdsaOk = .ok s') :
    s.nonces tx.sender < s'.nonces tx.sender := by
  unfold sendTransaction at h
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  rename_i hNonce
  split at h <;> try contradiction
  split at h
  · contradiction
  · split at h
    · contradiction
    · split at h <;> try contradiction
      split at h <;> try contradiction
      split at h <;> try contradiction
      injection h with hs
      subst hs
      simp [update]
      omega

theorem sendTransaction_invalid_mode_rejected (s : LedgerState) (caller : Address)
    (tx : TxParams) (ecdsaOk : Bool) (h : tx.signingMode = .invalid) :
    ∃ e, sendTransaction s caller tx ecdsaOk = .error e := by
  unfold sendTransaction
  split <;> try exact ⟨_, rfl⟩
  split <;> try exact ⟨_, rfl⟩
  split <;> try exact ⟨_, rfl⟩
  split <;> try exact ⟨_, rfl⟩
  split <;> try exact ⟨_, rfl⟩
  split <;> try exact ⟨_, rfl⟩
  simp [h]

theorem sendTransaction_hybrid_requires_both {s s' : LedgerState}
    {caller : Address} {tx : TxParams} {ecdsaOk : Bool}
    (hMode : tx.signingMode = .hybrid)
    (h : sendTransaction s caller tx ecdsaOk = .ok s') :
    tx.ecdsaSigLen = 65 ∧ ecdsaOk = true ∧ tx.pqSigLen > 0 := by
  unfold sendTransaction at h
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  simp only [hMode, beq_self_eq_true, Bool.true_or, Bool.true_and] at h
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  rename_i hLen hOk hPq
  refine ⟨?_, ?_, ?_⟩
  · simpa [bne_iff_ne] using hLen
  · cases ecdsaOk <;> simp at hOk ⊢
  · omega

/-! ## Solvency and Balance Conservation -/

theorem deposit_preserves_solvency {accounts : List Address}
    {s s' : LedgerState} {caller amount : Nat}
    (hNodup : accounts.Nodup) (hMem : caller ∈ accounts)
    (hSolv : Solvency accounts s)
    (h : deposit s caller amount = .ok s') :
    Solvency accounts s' := by
  unfold deposit at h
  split at h
  · contradiction
  · injection h with hs
    subst hs
    unfold Solvency
    have hSum := sumList_update_mem s.balances (k := caller)
      (v := s.balances caller + amount) hNodup hMem
    dsimp [Solvency] at hSolv ⊢
    omega

theorem withdraw_preserves_solvency {accounts : List Address}
    {s s' : LedgerState} {caller amount : Nat}
    (hNodup : accounts.Nodup) (hMem : caller ∈ accounts)
    (hSolv : Solvency accounts s)
    (h : withdraw s caller amount = .ok s') :
    Solvency accounts s' := by
  unfold withdraw at h
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  rename_i _ hBal hEth
  injection h with hs
  subst hs
  unfold Solvency
  have hSum := sumList_update_mem s.balances (k := caller)
    (v := s.balances caller - amount) hNodup hMem
  dsimp [Solvency] at hSolv ⊢
  omega

theorem sendTransaction_conserves_balance {accounts : List Address}
    {s s' : LedgerState} {caller : Address} {tx : TxParams} {ecdsaOk : Bool}
    (hNodup : accounts.Nodup)
    (hS : tx.sender ∈ accounts) (hR : tx.receiver ∈ accounts)
    (h : sendTransaction s caller tx ecdsaOk = .ok s') :
    sumList s'.balances accounts = sumList s.balances accounts := by
  unfold sendTransaction at h
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  rename_i hNeq
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  rename_i hBal
  split at h
  · contradiction
  · split at h
    · contradiction
    · split at h <;> try contradiction
      split at h <;> try contradiction
      split at h <;> try contradiction
      injection h with hs
      subst hs
      set b1 := update s.balances tx.sender (s.balances tx.sender - tx.amount)
      have h1 := sumList_update_mem s.balances (k := tx.sender)
        (v := s.balances tx.sender - tx.amount) hNodup hS
      have h2 := sumList_update_mem b1 (k := tx.receiver)
        (v := b1 tx.receiver + tx.amount) hNodup hR
      have hb1r : b1 tx.receiver = s.balances tx.receiver := by
        simp [b1, update, Ne.symm hNeq]
      dsimp
      omega

theorem sendTransaction_preserves_solvency {accounts : List Address}
    {s s' : LedgerState} {caller : Address} {tx : TxParams} {ecdsaOk : Bool}
    (hNodup : accounts.Nodup)
    (hS : tx.sender ∈ accounts) (hR : tx.receiver ∈ accounts)
    (hSolv : Solvency accounts s)
    (h : sendTransaction s caller tx ecdsaOk = .ok s') :
    Solvency accounts s' := by
  have hCons := sendTransaction_conserves_balance hNodup hS hR h
  unfold sendTransaction at h
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h <;> try contradiction
  split at h
  · contradiction
  · split at h
    · contradiction
    · split at h <;> try contradiction
      split at h <;> try contradiction
      split at h <;> try contradiction
      injection h with hs
      subst hs
      unfold Solvency at hSolv ⊢
      simpa [hCons] using hSolv

/-! ## EIP-2 Canonical Low-s Property -/

def secp256k1N : Nat :=
  0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141

def secp256k1HalfN : Nat :=
  0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0

/-- Any canonical low-s value has a malleated twin N - s strictly above
    secp256k1HalfN, so Transactions.sol and verifier.go reject it. -/
theorem eip2_high_s_rejected (s : Nat)
    (hPos : 0 < s) (hLow : s ≤ secp256k1HalfN) :
    secp256k1N - s > secp256k1HalfN := by
  unfold secp256k1N secp256k1HalfN at *
  omega

end HybridPQC.Ledger
