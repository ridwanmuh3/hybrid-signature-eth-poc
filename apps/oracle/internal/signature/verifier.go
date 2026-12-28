package signature

import (
	"fmt"
	"math/big"
	"strings"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/open-quantum-safe/liboqs-go/oqs"
)

// secp256k1HalfN matches SECP256K1_HALF_N in Transactions.sol (EIP-2 / SEC-1).
var secp256k1HalfN, _ = new(big.Int).SetString(
	"7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0",
	16,
)

// normalizeAndCheckLowS enforces EIP-2 canonical low-s and accepts both
// Ethereum recovery IDs (27/28) and go-ethereum IDs (0/1). Returns a copy
// normalized to v in {0, 1} for crypto.SigToPub.
func normalizeAndCheckLowS(signature []byte) ([]byte, bool) {
	if len(signature) != 65 {
		return nil, false
	}
	s := new(big.Int).SetBytes(signature[32:64])
	if s.Sign() <= 0 || s.Cmp(secp256k1HalfN) > 0 {
		return nil, false
	}
	v := signature[64]
	if v == 27 || v == 28 {
		v -= 27
	}
	if v != 0 && v != 1 {
		return nil, false
	}
	norm := make([]byte, 65)
	copy(norm, signature)
	norm[64] = v
	return norm, true
}

type SignatureVerifier struct {
	algorithm string
	mode      string
}

func NewSignatureVerifier(algorithm, mode string) *SignatureVerifier {
	return &SignatureVerifier{
		algorithm: algorithm,
		mode:      mode,
	}
}

func (v *SignatureVerifier) Verify(hashData common.Hash, signature, publicKey []byte, sender common.Address) (bool, string) {
	switch v.mode {
	case "single":
		return v.VerifySingle(hashData, signature, publicKey, sender)
	case "hybrid":
		return v.VerifyHybrid(hashData, signature, publicKey, sender)
	default:
		return false, "Invalid verification mode"
	}
}

func (v *SignatureVerifier) VerifySingle(hashData common.Hash, signature, publicKey []byte, sender common.Address) (bool, string) {
	if v.algorithm == "ECDSA" {
		return v.VerifyECDSA(hashData, signature, publicKey, sender)
	}
	return v.VerifyPQC(hashData, signature, publicKey)
}

func (v *SignatureVerifier) VerifyECDSA(hashData common.Hash, signature, publicKey []byte, sender common.Address) (bool, string) {
	if len(signature) != 65 {
		return false, "Invalid Secp256k1 signature length"
	}

	normSig, ok := normalizeAndCheckLowS(signature)
	if !ok {
		return false, "Non-canonical or invalid Secp256k1 signature (EIP-2)"
	}

	sigPublicKey, err := crypto.SigToPub(hashData.Bytes(), normSig)
	if err != nil {
		return false, "Secp256k1 recovery failed"
	}

	recoveredAddress := crypto.PubkeyToAddress(*sigPublicKey)

	expectedAddress, err := crypto.UnmarshalPubkey(publicKey)
	if err != nil {
		return false, "Invalid Secp256k1 public key"
	}
	derivedAddress := crypto.PubkeyToAddress(*expectedAddress)

	if recoveredAddress == sender && recoveredAddress == derivedAddress {
		return true, "Valid Standard Secp256k1 Signature (Matches Sender)"
	}

	return false, fmt.Sprintf("Invalid Secp256k1: Recovered %s != Sender %s", recoveredAddress.Hex(), sender.Hex())
}

func (v *SignatureVerifier) VerifyPQC(hashData common.Hash, signature, publicKey []byte) (bool, string) {
	if len(signature) == 0 || len(publicKey) == 0 {
		return false, "Empty PQC signature or public key"
	}

	verifier := oqs.Signature{}

	if err := verifier.Init(v.algorithm, nil); err != nil {
		return false, "OQS initialization failed"
	}

	defer verifier.Clean()

	details := verifier.Details()
	if len(publicKey) != details.LengthPublicKey {
		return false, fmt.Sprintf("Invalid PQC public key length: got %d, want %d", len(publicKey), details.LengthPublicKey)
	}
	if len(signature) > details.MaxLengthSignature {
		return false, fmt.Sprintf("Invalid PQC signature length: got %d, max %d", len(signature), details.MaxLengthSignature)
	}

	result, err := verifier.Verify(hashData.Bytes(), signature, publicKey)
	if err != nil {
		return false, "OQS verification error"
	}

	if result {
		return true, fmt.Sprintf("Valid Post-Quantum (%s) Signature", v.algorithm)
	}

	return false, "Invalid Post-Quantum Signature"
}

func (v *SignatureVerifier) VerifyHybrid(hashData common.Hash, signature, publicKey []byte, sender common.Address) (bool, string) {
	sigFields, err := decodeTLV(signature)
	if err != nil {
		return false, fmt.Sprintf("hybrid signature TLV: %v", err)
	}
	pubFields, err := decodeTLV(publicKey)
	if err != nil {
		return false, fmt.Sprintf("hybrid public key TLV: %v", err)
	}

	ecdsaSig, err := requireField(sigFields, TagECDSASig)
	if err != nil {
		return false, fmt.Sprintf("missing ECDSA sig: %v", err)
	}
	pqcSig, err := requireField(sigFields, TagPQCSig)
	if err != nil {
		return false, fmt.Sprintf("missing PQC sig: %v", err)
	}
	ecdsaPub, err := requireField(pubFields, TagECDSAPub)
	if err != nil {
		return false, fmt.Sprintf("missing ECDSA pub: %v", err)
	}
	pqcPub, err := requireField(pubFields, TagPQCPub)
	if err != nil {
		return false, fmt.Sprintf("missing PQC pub: %v", err)
	}

	// Algorithm binding: TagAlgorithm is mandatory in both blobs, both must
	// match each other, and both must match this verifier's configured algorithm.
	sigAlgoBytes, err := requireField(sigFields, TagAlgorithm)
	if err != nil {
		return false, fmt.Sprintf("missing sig algorithm: %v", err)
	}
	pubAlgoBytes, err := requireField(pubFields, TagAlgorithm)
	if err != nil {
		return false, fmt.Sprintf("missing pub algorithm: %v", err)
	}
	sigAlgo := string(sigAlgoBytes)
	pubAlgo := string(pubAlgoBytes)
	if sigAlgo != pubAlgo {
		return false, fmt.Sprintf("algorithm mismatch: sig=%s pub=%s", sigAlgo, pubAlgo)
	}
	if sigAlgo != v.algorithm {
		return false, fmt.Sprintf("sig algorithm %q does not match verifier %q", sigAlgo, v.algorithm)
	}
	if !strings.HasPrefix(v.algorithm, "Hybrid-Secp256k1-") {
		return false, fmt.Sprintf("invalid hybrid algorithm %q", v.algorithm)
	}

	parsedAlgorithm := strings.TrimPrefix(v.algorithm, "Hybrid-Secp256k1-")
	if parsedAlgorithm == "" {
		return false, "missing PQC algorithm in hybrid identifier"
	}

	ecdsaValid := v.VerifyHybridECDSA(hashData, ecdsaSig, ecdsaPub, sender)
	pqsValid := v.VerifyHybridPQC(hashData, pqcSig, pqcPub, parsedAlgorithm)

	if ecdsaValid && pqsValid {
		return true, fmt.Sprintf("Valid Hybrid Signature (Secp256k1 + %s)", parsedAlgorithm)
	}
	return false, fmt.Sprintf("Hybrid Failed -> ECDSA: %v, PQS: %v", ecdsaValid, pqsValid)
}

func (v *SignatureVerifier) VerifyHybridECDSA(hashData common.Hash, signature, publicKey []byte, sender common.Address) bool {
	if len(publicKey) != 65 {
		return false
	}
	normSig, ok := normalizeAndCheckLowS(signature)
	if !ok {
		return false
	}

	sigPublicKey, err := crypto.SigToPub(hashData.Bytes(), normSig)
	if err != nil {
		return false
	}

	recoveredAddress := crypto.PubkeyToAddress(*sigPublicKey)
	expectedAddress, err := crypto.UnmarshalPubkey(publicKey)
	if err != nil {
		return false
	}

	derivedAddress := crypto.PubkeyToAddress(*expectedAddress)
	return recoveredAddress == sender && recoveredAddress == derivedAddress
}

func (v *SignatureVerifier) VerifyHybridPQC(hashData common.Hash, signature, publicKey []byte, algorithm string) bool {
	if len(signature) == 0 || len(publicKey) == 0 {
		return false
	}

	verifier := oqs.Signature{}

	if err := verifier.Init(algorithm, nil); err != nil {
		return false
	}

	defer verifier.Clean()

	details := verifier.Details()
	if len(publicKey) != details.LengthPublicKey || len(signature) > details.MaxLengthSignature {
		return false
	}

	valid, err := verifier.Verify(hashData.Bytes(), signature, publicKey)
	return err == nil && valid
}
