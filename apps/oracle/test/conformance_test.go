package integration_test

import (
	"encoding/binary"
	"math/big"
	"testing"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/ridwanmuh3/hybrid-pqc-poc/apps/oracle/internal/model"
	"github.com/ridwanmuh3/hybrid-pqc-poc/apps/oracle/internal/signature"
)

type rawTLVEntry struct {
	tag   byte
	value []byte
}

func buildRawTLV(entries []rawTLVEntry) []byte {
	buf := []byte{0x48, 0x59, 0x42, 0x53, 0x01} // "HYBS" + version 0x01
	for _, e := range entries {
		var lenBuf [4]byte
		binary.BigEndian.PutUint32(lenBuf[:], uint32(len(e.value)))
		buf = append(buf, e.tag)
		buf = append(buf, lenBuf[:]...)
		buf = append(buf, e.value...)
	}
	return buf
}

func TestConformance_TLVMalleability_RejectsUnknownTag(t *testing.T) {
	blob := buildRawTLV([]rawTLVEntry{
		{signature.TagAlgorithm, []byte("Hybrid-Secp256k1-ML-DSA-65")},
		{0x08, []byte("smuggled")},
	})
	_, err := signature.DecodeTLV(blob)
	assert.ErrorIs(t, err, signature.ErrUnknownTag)
}

func TestConformance_TLVMalleability_RejectsOutOfOrderTags(t *testing.T) {
	blob := buildRawTLV([]rawTLVEntry{
		{signature.TagECDSASig, make([]byte, 65)},
		{signature.TagAlgorithm, []byte("Hybrid-Secp256k1-ML-DSA-65")},
		{signature.TagPQCSig, []byte{0x01}},
	})
	_, err := signature.DecodeTLV(blob)
	assert.ErrorIs(t, err, signature.ErrNonCanonicalOrder)
}

func TestConformance_TLVMalleability_RejectsMissingAlgorithmTag(t *testing.T) {
	blob := buildRawTLV([]rawTLVEntry{
		{signature.TagECDSASig, make([]byte, 65)},
		{signature.TagPQCSig, []byte{0x01}},
	})
	_, err := signature.DecodeTLV(blob)
	assert.ErrorIs(t, err, signature.ErrMissingField)
}

func TestConformance_TLVMalleability_RejectsEmptyAlgorithmTag(t *testing.T) {
	blob := buildRawTLV([]rawTLVEntry{
		{signature.TagAlgorithm, []byte{}},
		{signature.TagECDSASig, make([]byte, 65)},
		{signature.TagPQCSig, []byte{0x01}},
	})
	_, err := signature.DecodeTLV(blob)
	assert.ErrorIs(t, err, signature.ErrMissingField)
}

func TestConformance_TLVMalleability_RejectsOversizedBlob(t *testing.T) {
	blob := make([]byte, 64*1024+1)
	copy(blob[:5], []byte{0x48, 0x59, 0x42, 0x53, 0x01})
	_, err := signature.DecodeTLV(blob)
	assert.ErrorIs(t, err, signature.ErrTruncated)
}

func TestConformance_ECDSA_RejectsHighS(t *testing.T) {
	secp256k1N, _ := new(big.Int).SetString(
		"FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141",
		16,
	)

	keys := newECDSAKeys(t)
	sk, err := crypto.ToECDSA(keys.privateKey)
	require.NoError(t, err)

	sig, err := crypto.Sign(hashA.Bytes(), sk)
	require.NoError(t, err)
	require.Len(t, sig, 65)

	// Malleate (r, s, v) -> (r, N - s, v ^ 1).
	malleated := make([]byte, 65)
	copy(malleated, sig)
	s := new(big.Int).SetBytes(sig[32:64])
	highS := new(big.Int).Sub(secp256k1N, s)
	highSBytes := make([]byte, 32)
	highS.FillBytes(highSBytes)
	copy(malleated[32:64], highSBytes)
	malleated[64] ^= 1

	verifier := signature.NewSignatureVerifier("ECDSA", "single")
	valid, note := verifier.Verify(hashA, malleated, keys.publicKey, keys.sender)
	assert.False(t, valid, "high-s ECDSA sig must be rejected off-chain: %s", note)

	hybridVerifier := signature.NewSignatureVerifier("Hybrid-Secp256k1-ML-DSA-65", "hybrid")
	assert.False(t, hybridVerifier.VerifyHybridECDSA(hashA, malleated, keys.publicKey, keys.sender))
}

func TestConformance_ECDSA_AcceptsV27And28(t *testing.T) {
	keys := newECDSAKeys(t)
	sk, err := crypto.ToECDSA(keys.privateKey)
	require.NoError(t, err)

	sig, err := crypto.Sign(hashA.Bytes(), sk)
	require.NoError(t, err)

	ethSig := make([]byte, 65)
	copy(ethSig, sig)
	ethSig[64] += 27 // convert {0, 1} -> {27, 28} as emitted by Solidity / ethers

	verifier := signature.NewSignatureVerifier("ECDSA", "single")
	valid, note := verifier.Verify(hashA, ethSig, keys.publicKey, keys.sender)
	assert.True(t, valid, "v=27/28 low-s ECDSA sig must verify identically to Solidity: %s", note)

	hybridVerifier := signature.NewSignatureVerifier("Hybrid-Secp256k1-ML-DSA-65", "hybrid")
	assert.True(t, hybridVerifier.VerifyHybridECDSA(hashA, ethSig, keys.publicKey, keys.sender))
}

func TestConformance_VerifyHybrid_RequiresTagAlgorithm(t *testing.T) {
	k := newHybridKeys(t, "ML-DSA-65")
	sig := hybridSign(t, hashA, "ML-DSA-65", k.privateKey)
	sigFields, err := signature.DecodeTLV(sig)
	require.NoError(t, err)

	sigWithoutAlg := buildRawTLV([]rawTLVEntry{
		{signature.TagECDSASig, sigFields[signature.TagECDSASig]},
		{signature.TagPQCSig, sigFields[signature.TagPQCSig]},
	})
	valid, note := hybridVerify(hashA, "ML-DSA-65", sigWithoutAlg, k.publicKey, k.sender)
	assert.False(t, valid, "hybrid sig without TagAlgorithm must be rejected: %s", note)
}

func TestConformance_RequestValidation(t *testing.T) {
	t.Run("GenerateKeypair rejects unsupported hybrid algo", func(t *testing.T) {
		req := model.GenerateKeypairRequest{Mode: "hybrid", Algorithm: "UNKNOWN-PQC"}
		assert.Error(t, req.Validate())
	})

	t.Run("SendAndSignTx rejects invalid hex address", func(t *testing.T) {
		req := model.SendAndSignTxRequest{
			Sender:     "0xZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ",
			Receiver:   "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
			Amount:     "100",
			PrivateKey: "0x0102",
			Algorithm:  "ECDSA",
			Mode:       "single",
		}
		assert.Error(t, req.Validate())
	})

	t.Run("SendAndSignTx rejects self-transfer", func(t *testing.T) {
		addr := "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
		req := model.SendAndSignTxRequest{
			Sender:     addr,
			Receiver:   addr,
			Amount:     "100",
			PrivateKey: "0x0102",
			Algorithm:  "ECDSA",
			Mode:       "single",
		}
		assert.Error(t, req.Validate())
	})

	t.Run("SendAndSignTx rejects zero and negative amount", func(t *testing.T) {
		for _, amt := range []string{"0", "-100", "+100", "1.5", ""} {
			req := model.SendAndSignTxRequest{
				Sender:     "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
				Receiver:   "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
				Amount:     amt,
				PrivateKey: "0x0102",
				Algorithm:  "ECDSA",
				Mode:       "single",
			}
			assert.Error(t, req.Validate(), "amount=%q must fail validation", amt)
		}
	})

	t.Run("SendAndSignTx rejects unsupported hybrid algorithm", func(t *testing.T) {
		req := model.SendAndSignTxRequest{
			Sender:     "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
			Receiver:   "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
			Amount:     "100",
			PrivateKey: "0x0102",
			Algorithm:  "Hybrid-Secp256k1-NOPE",
			Mode:       "hybrid",
		}
		assert.Error(t, req.Validate())
	})

	t.Run("VerifyByHash rejects short hash and odd hex key", func(t *testing.T) {
		req := model.VerifyByHashRequest{TxHash: "0x1234", PublicKey: "0x123"}
		assert.Error(t, req.Validate())
		_ = common.Address{}
	})
}
