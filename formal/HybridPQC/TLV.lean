/-
  HybridPQC.TLV — Formal specification and properties of the HYBS v0x01
  binary wire format implemented in apps/oracle/internal/signature/tlv.go.

  Cryptographic primitives are out of scope here; this module verifies
  framing, bounds, canonical ordering, termination, round-trip identity,
  and non-malleability (injectivity).
-/

namespace HybridPQC.TLV

abbrev Byte := Fin 256

def tlvMagic : List Byte :=
  [⟨0x48, by decide⟩, ⟨0x59, by decide⟩, ⟨0x42, by decide⟩, ⟨0x53, by decide⟩]

def tlvVersion : Byte := ⟨0x01, by decide⟩

def tlvMaxBlobSize : Nat := 65536

inductive Tag where
  | algorithm
  | ecdsaPriv
  | ecdsaPub
  | pqcPriv
  | pqcPub
  | ecdsaSig
  | pqcSig
  deriving DecidableEq, Repr

def Tag.code : Tag → Nat
  | .algorithm => 0x01
  | .ecdsaPriv => 0x02
  | .ecdsaPub  => 0x03
  | .pqcPriv   => 0x04
  | .pqcPub    => 0x05
  | .ecdsaSig  => 0x06
  | .pqcSig    => 0x07

def Tag.toByte (t : Tag) : Byte :=
  ⟨t.code, by cases t <;> decide⟩

def Tag.ofByte (b : Byte) : Option Tag :=
  match b.val with
  | 0x01 => some .algorithm
  | 0x02 => some .ecdsaPriv
  | 0x03 => some .ecdsaPub
  | 0x04 => some .pqcPriv
  | 0x05 => some .pqcPub
  | 0x06 => some .ecdsaSig
  | 0x07 => some .pqcSig
  | _    => none

theorem Tag.ofByte_toByte (t : Tag) : Tag.ofByte t.toByte = some t := by
  cases t <;> rfl

theorem Tag.toByte_ofByte {b : Byte} {t : Tag} (h : Tag.ofByte b = some t) :
    t.toByte = b := by
  unfold Tag.ofByte at h
  split at h <;> cases h <;> apply Fin.ext <;> simp_all [Tag.toByte, Tag.code]

structure Field where
  tag   : Tag
  value : List Byte
  deriving DecidableEq, Repr

inductive TLVError where
  | truncated
  | invalidMagic
  | invalidVersion
  | unknownTag
  | duplicateTag
  | nonCanonicalOrder
  | missingAlgorithm
  deriving DecidableEq, Repr

def be32 (n : Nat) : List Byte :=
  [ ⟨(n / 16777216) % 256, Nat.mod_lt _ (by decide)⟩
  , ⟨(n / 65536) % 256, Nat.mod_lt _ (by decide)⟩
  , ⟨(n / 256) % 256, Nat.mod_lt _ (by decide)⟩
  , ⟨n % 256, Nat.mod_lt _ (by decide)⟩ ]

def readBe32 (b0 b1 b2 b3 : Byte) : Nat :=
  b0.val * 16777216 + b1.val * 65536 + b2.val * 256 + b3.val

theorem readBe32_be32 (n : Nat) (h : n < 4294967296) :
    readBe32
      ⟨(n / 16777216) % 256, Nat.mod_lt _ (by decide)⟩
      ⟨(n / 65536) % 256, Nat.mod_lt _ (by decide)⟩
      ⟨(n / 256) % 256, Nat.mod_lt _ (by decide)⟩
      ⟨n % 256, Nat.mod_lt _ (by decide)⟩ = n := by
  dsimp [readBe32]
  omega

theorem be32_readBe32 (b0 b1 b2 b3 : Byte) :
    be32 (readBe32 b0 b1 b2 b3) = [b0, b1, b2, b3] := by
  have h0 : b0.val < 256 := b0.isLt
  have h1 : b1.val < 256 := b1.isLt
  have h2 : b2.val < 256 := b2.isLt
  have h3 : b3.val < 256 := b3.isLt
  simp only [be32, readBe32, List.cons.injEq, and_true]
  refine ⟨Fin.ext ?_, Fin.ext ?_, Fin.ext ?_, Fin.ext ?_⟩ <;> dsimp <;> omega

def encodeField (f : Field) : List Byte :=
  f.tag.toByte :: be32 f.value.length ++ f.value

def encodeFields : List Field → List Byte
  | []      => []
  | f :: fs => encodeField f ++ encodeFields fs

def encodeTLV (fields : List Field) : List Byte :=
  tlvMagic ++ [tlvVersion] ++ encodeFields fields

def decodeFields (bs : List Byte) : Except TLVError (List Field) :=
  match bs with
  | [] => .ok []
  | tb :: l0 :: l1 :: l2 :: l3 :: rest =>
    match Tag.ofByte tb with
    | none => .error .unknownTag
    | some tag =>
      let fieldLen := readBe32 l0 l1 l2 l3
      if rest.length < fieldLen then
        .error .truncated
      else
        let val := rest.take fieldLen
        let rem := rest.drop fieldLen
        match decodeFields rem with
        | .error e => .error e
        | .ok fs   => .ok (⟨tag, val⟩ :: fs)
  | _ => .error .truncated
termination_by bs.length
decreasing_by
  simp [List.length_drop]
  omega

def strictlySorted : Option Tag → List Field → Bool
  | _, [] => true
  | none, f :: fs => strictlySorted (some f.tag) fs
  | some prev, f :: fs => decide (prev.code < f.tag.code) && strictlySorted (some f.tag) fs

def hasNonEmptyAlg : List Field → Bool
  | [] => false
  | f :: fs => (f.tag == .algorithm && !f.value.isEmpty) || hasNonEmptyAlg fs

def decodeTLV (data : List Byte) : Except TLVError (List Field) :=
  if data.length > tlvMaxBlobSize then
    .error .truncated
  else
    match data with
    | m0 :: m1 :: m2 :: m3 :: ver :: body =>
      if [m0, m1, m2, m3] != tlvMagic then
        .error .invalidMagic
      else if ver != tlvVersion then
        .error .invalidVersion
      else
        match decodeFields body with
        | .error e => .error e
        | .ok fs =>
          if !strictlySorted none fs then
            .error .nonCanonicalOrder
          else if !hasNonEmptyAlg fs then
            .error .missingAlgorithm
          else
            .ok fs
    | _ => .error .truncated

/-! ## Core Theorems -/

theorem decodeFields_sound :
    ∀ (bs : List Byte) (fs : List Field),
      decodeFields bs = .ok fs → encodeFields fs = bs := by
  intro bs
  induction bs using decodeFields.induct with
  | case1 =>
    intro fs h
    simp [decodeFields] at h
    subst h
    rfl
  | case2 tb l0 l1 l2 l3 rest hUnknown =>
    intro fs h
    simp [decodeFields, hUnknown] at h
  | case3 tb l0 l1 l2 l3 rest tag hTag hTrunc =>
    intro fs h
    simp [decodeFields, hTag, hTrunc] at h
  | case4 tb l0 l1 l2 l3 rest tag hTag hLen e hErr =>
    intro fs h
    simp [decodeFields, hTag, hLen, hErr] at h
  | case5 tb l0 l1 l2 l3 rest tag hTag hLen fs' hRec ih =>
    intro fs h
    simp [decodeFields, hTag, hLen, hRec] at h
    subst h
    have hValLen : (rest.take (readBe32 l0 l1 l2 l3)).length = readBe32 l0 l1 l2 l3 := by
      rw [List.length_take]
      omega
    have hRecEq := ih fs' hRec
    have hTagEq := Tag.toByte_ofByte hTag
    simp only [encodeFields, encodeField, hValLen, be32_readBe32, hTagEq, hRecEq,
      List.cons_append, List.append_assoc, List.take_append_drop]

theorem decodeTLV_sound {data : List Byte} {fs : List Field}
    (h : decodeTLV data = .ok fs) : encodeTLV fs = data := by
  unfold decodeTLV at h
  split at h
  · contradiction
  · split at h
    · rename_i m0 m1 m2 m3 ver body
      split at h
      · contradiction
      · rename_i hMagic
        split at h
        · contradiction
        · rename_i hVer
          split at h
          · contradiction
          · rename_i hDec
            split at h
            · contradiction
            · split at h
              · contradiction
              · injection h with hfs
                subst hfs
                have hm : [m0, m1, m2, m3] = tlvMagic := by
                  simpa [bne_iff_ne] using hMagic
                have hv : ver = tlvVersion := by
                  simpa [bne_iff_ne] using hVer
                have hb : encodeFields fs = body := decodeFields_sound body fs hDec
                simp [encodeTLV, hb, ← hm, ← hv]
    · contradiction

/-- Non-malleability (injectivity): any two wire blobs decoding to the same
    canonical field list are byte-for-byte identical. -/
theorem decodeTLV_non_malleable {b1 b2 : List Byte} {fs : List Field}
    (h1 : decodeTLV b1 = .ok fs) (h2 : decodeTLV b2 = .ok fs) : b1 = b2 := by
  rw [← decodeTLV_sound h1, decodeTLV_sound h2]

theorem decodeTLV_respects_bound {data : List Byte}
    (h : data.length > tlvMaxBlobSize) : decodeTLV data = .error .truncated := by
  simp [decodeTLV, h]

theorem decodeTLV_strictly_sorted {data : List Byte} {fs : List Field}
    (h : decodeTLV data = .ok fs) : strictlySorted none fs = true := by
  unfold decodeTLV at h
  split at h
  · contradiction
  · split at h
    · split at h
      · contradiction
      · split at h
        · contradiction
        · split at h
          · contradiction
          · split at h
            · contradiction
            · rename_i hSorted
              split at h
              · contradiction
              · injection h with hfs
                subst hfs
                simpa using hSorted
    · contradiction

theorem decodeTLV_has_algorithm {data : List Byte} {fs : List Field}
    (h : decodeTLV data = .ok fs) : hasNonEmptyAlg fs = true := by
  unfold decodeTLV at h
  split at h
  · contradiction
  · split at h
    · split at h
      · contradiction
      · split at h
        · contradiction
        · split at h
          · contradiction
          · split at h
            · contradiction
            · split at h
              · contradiction
              · rename_i hAlg
                injection h with hfs
                subst hfs
                simpa using hAlg
    · contradiction

theorem decodeFields_encodeFields :
    ∀ (fs : List Field),
      (∀ f ∈ fs, f.value.length < 4294967296) →
      decodeFields (encodeFields fs) = .ok fs
  | [], _ => by rfl
  | f :: fs, hBound => by
    have hf : f.value.length < 4294967296 := hBound f (by simp)
    have hfs : ∀ g ∈ fs, g.value.length < 4294967296 :=
      fun g hg => hBound g (by simp [hg])
    have ih := decodeFields_encodeFields fs hfs
    have hRead := readBe32_be32 f.value.length hf
    have hTake : (f.value ++ encodeFields fs).take f.value.length = f.value := by
      simp [List.take_left]
    have hDrop : (f.value ++ encodeFields fs).drop f.value.length = encodeFields fs := by
      simp [List.drop_left]
    unfold encodeFields encodeField be32
    simp only [List.cons_append, List.nil_append]
    unfold decodeFields
    simp only [Tag.ofByte_toByte, hRead, List.length_append,
      Nat.lt_add_right_iff_pos, Nat.not_lt_of_ge (Nat.le_add_right _ _),
      ↓reduceIte, hTake, hDrop, ih]

/-- Round-trip identity: encoding a valid canonical field list and decoding it
    returns the exact original field list. -/
theorem decodeTLV_encodeTLV (fs : List Field)
    (hSize   : (encodeTLV fs).length ≤ tlvMaxBlobSize)
    (hBound  : ∀ f ∈ fs, f.value.length < 4294967296)
    (hSorted : strictlySorted none fs = true)
    (hAlg    : hasNonEmptyAlg fs = true) :
    decodeTLV (encodeTLV fs) = .ok fs := by
  have hNotOver : ¬ (encodeTLV fs).length > tlvMaxBlobSize := Nat.not_lt_of_ge hSize
  have hDec := decodeFields_encodeFields fs hBound
  unfold decodeTLV
  rw [if_neg hNotOver]
  simp [encodeTLV, tlvMagic, tlvVersion, hDec, hSorted, hAlg]

end HybridPQC.TLV
