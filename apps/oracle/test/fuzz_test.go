package integration_test

import (
	"encoding/binary"
	"math/big"
	"sort"
	"testing"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/types"

	transactions "github.com/ridwanmuh3/hybrid-pqc-poc/apps/oracle/artifacts"
	"github.com/ridwanmuh3/hybrid-pqc-poc/apps/oracle/internal/chain"
	"github.com/ridwanmuh3/hybrid-pqc-poc/apps/oracle/internal/signature"
	"github.com/ridwanmuh3/hybrid-pqc-poc/apps/oracle/internal/util"
)

func encodeCanonicalFields(fields map[byte][]byte) []byte {
	tags := make([]int, 0, len(fields))
	for tag := range fields {
		tags = append(tags, int(tag))
	}
	sort.Ints(tags)

	buf := []byte{0x48, 0x59, 0x42, 0x53, 0x01}
	for _, t := range tags {
		v := fields[byte(t)]
		var lenBuf [4]byte
		binary.BigEndian.PutUint32(lenBuf[:], uint32(len(v)))
		buf = append(buf, byte(t))
		buf = append(buf, lenBuf[:]...)
		buf = append(buf, v...)
	}
	return buf
}

func FuzzDecodeTLV(f *testing.F) {
	f.Add(signature.EncodeSigTLV("Hybrid-Secp256k1-ML-DSA-65", make([]byte, 65), []byte{0x01, 0x02}))
	f.Add(signature.EncodePubKeyTLV("Hybrid-Secp256k1-ML-DSA-65", make([]byte, 65), []byte{0xaa, 0xbb}))
	f.Add(signature.EncodePrivKeyTLV("Hybrid-Secp256k1-ML-DSA-65", make([]byte, 32), []byte{0xcc}))
	f.Add([]byte{})
	f.Add([]byte{0x48, 0x59, 0x42, 0x53, 0x01})
	f.Add([]byte{0x48, 0x59, 0x42, 0x53, 0x02})
	f.Add([]byte{0x48, 0x59, 0x42, 0x53, 0x01, 0x01, 0x00, 0x00, 0x00, 0x01, 'A', 0x01, 0x00, 0x00, 0x00, 0x01, 'B'})
	f.Add([]byte{0x48, 0x59, 0x42, 0x53, 0x01, 0x08, 0x00, 0x00, 0x00, 0x01, 'X'})
	f.Add([]byte{0x48, 0x59, 0x42, 0x53, 0x01, 0x06, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 'A'})

	f.Fuzz(func(t *testing.T, data []byte) {
		fields, err := signature.DecodeTLV(data)
		if len(data) > 64*1024 && err == nil {
			t.Fatalf("oversized TLV blob accepted: len=%d", len(data))
		}
		if err != nil {
			return
		}
		alg, ok := fields[signature.TagAlgorithm]
		if !ok || len(alg) == 0 {
			t.Fatalf("accepted TLV blob without non-empty TagAlgorithm")
		}
		for tag := range fields {
			if tag < signature.TagAlgorithm || tag > signature.TagPQCSig {
				t.Fatalf("accepted unknown TLV tag: 0x%02x", tag)
			}
		}
		reencoded := encodeCanonicalFields(fields)
		if string(reencoded) != string(data) {
			t.Fatalf("non-canonical TLV accepted: input=%x reencoded=%x", data, reencoded)
		}
	})
}

func FuzzTransactionDecoder(f *testing.F) {
	decoder, err := chain.NewTransactionDecoder()
	if err != nil {
		f.Fatalf("failed to init decoder: %v", err)
	}

	validData, err := decoder.ContractABI.Pack("sendTransaction", transactions.TransactionsTxParams{
		Nonce:            big.NewInt(1),
		Sender:           common.HexToAddress("0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"),
		Receiver:         common.HexToAddress("0x70997970C51812dc3A010C7d01b50e0d17dc79C8"),
		SigningAlgorithm: "Hybrid-Secp256k1-ML-DSA-65",
		SigningMode:      "hybrid",
		Message:          "hello",
		Amount:           big.NewInt(100),
		EcdsaSignature:   make([]byte, 65),
		PqSignature:      []byte{0x01, 0x02},
	})
	if err != nil {
		f.Fatalf("failed to pack seed calldata: %v", err)
	}

	f.Add(validData)
	f.Add([]byte{})
	f.Add([]byte{0x01, 0x02})
	f.Add(validData[:4])

	f.Fuzz(func(t *testing.T, calldata []byte) {
		tx := types.NewTx(&types.LegacyTx{
			Nonce:    0,
			GasPrice: big.NewInt(1),
			Gas:      21000,
			Value:    big.NewInt(0),
			Data:     calldata,
		})
		_, _ = decoder.Decode(tx)
	})
}

func FuzzHashEthSignedData(f *testing.F) {
	f.Add(uint64(31337), uint64(1), "ML-DSA-65", "single", "hello", uint64(100))
	f.Add(uint64(11155111), uint64(42), "Hybrid-Secp256k1-ML-DSA-65", "hybrid", "", uint64(1))

	sender := common.HexToAddress("0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266")
	receiver := common.HexToAddress("0x70997970C51812dc3A010C7d01b50e0d17dc79C8")

	f.Fuzz(func(t *testing.T, chainID, nonce uint64, algo, mode, message string, amount uint64) {
		cid := new(big.Int).SetUint64(chainID)
		n1 := new(big.Int).SetUint64(nonce)
		n2 := new(big.Int).Add(n1, big.NewInt(1))
		amt := new(big.Int).SetUint64(amount)

		h1, err := util.HashEthSignedData(cid, n1, sender, receiver, algo, mode, message, amt)
		if err != nil {
			t.Fatalf("unexpected hash error: %v", err)
		}
		h1Repeat, err := util.HashEthSignedData(cid, n1, sender, receiver, algo, mode, message, amt)
		if err != nil {
			t.Fatalf("unexpected repeat hash error: %v", err)
		}
		if h1 != h1Repeat {
			t.Fatalf("HashEthSignedData non-deterministic")
		}

		h2, err := util.HashEthSignedData(cid, n2, sender, receiver, algo, mode, message, amt)
		if err != nil {
			t.Fatalf("unexpected second hash error: %v", err)
		}
		if h1 == h2 {
			t.Fatalf("distinct nonces produced identical hash: %s", h1.Hex())
		}
	})
}
