package model

import (
	"fmt"
	"math/big"
	"strings"
)

func isHexChar(c byte) bool {
	return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')
}

func isValidHexString(s string) bool {
	if !strings.HasPrefix(s, "0x") || len(s) <= 2 || len(s)%2 != 0 {
		return false
	}
	for i := 2; i < len(s); i++ {
		if !isHexChar(s[i]) {
			return false
		}
	}
	return true
}

func isValidHexAddress(s string) bool {
	return len(s) == 42 && isValidHexString(s)
}

func isValidHexHash(s string) bool {
	return len(s) == 66 && isValidHexString(s)
}

func isPositiveDecimal(s string) bool {
	if len(s) == 0 {
		return false
	}
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return false
		}
	}
	n, ok := new(big.Int).SetString(s, 10)
	return ok && n.Sign() > 0
}

// SupportedAlgorithms is the allowlist of PQC algorithms the oracle accepts.
var SupportedAlgorithms = map[string]bool{
	"ML-DSA-44": true, "ML-DSA-65": true, "ML-DSA-87": true,
	"Falcon-512": true, "Falcon-1024": true,
	"MAYO-1": true, "MAYO-3": true, "MAYO-5": true,
	"SNOVA_I_K": true, "SNOVA_III_K": true, "SNOVA_V_K": true,
}

type GenerateKeypairRequest struct {
	Algorithm       string `json:"algorithm"`
	Mode            string `json:"mode"`
	EcdsaPrivateKey string `json:"ecdsa_private_key,omitempty"`
}

func (r *GenerateKeypairRequest) Validate() error {
	if r.Mode != "single" && r.Mode != "hybrid" {
		return fmt.Errorf("mode must be 'single' or 'hybrid', got %q", r.Mode)
	}
	if r.Mode == "hybrid" {
		if !SupportedAlgorithms[r.Algorithm] {
			return fmt.Errorf("hybrid mode requires a supported PQC algorithm, not %q", r.Algorithm)
		}
	}
	if r.Mode == "single" && r.Algorithm != "ECDSA" {
		if !SupportedAlgorithms[r.Algorithm] {
			return fmt.Errorf("unsupported algorithm %q", r.Algorithm)
		}
	}
	return nil
}

type SendAndSignTxRequest struct {
	Sender     string `json:"sender"`
	Receiver   string `json:"receiver"`
	Message    string `json:"message"`
	Amount     string `json:"amount"`
	PrivateKey string `json:"private_key"`
	Algorithm  string `json:"algorithm"`
	Mode       string `json:"mode"`
}

func (r *SendAndSignTxRequest) Validate() error {
	var errs []string
	if !isValidHexAddress(r.Sender) {
		errs = append(errs, "sender must be a 0x-prefixed 40-hex-char address")
	}
	if !isValidHexAddress(r.Receiver) {
		errs = append(errs, "receiver must be a 0x-prefixed 40-hex-char address")
	}
	if isValidHexAddress(r.Sender) && isValidHexAddress(r.Receiver) && strings.EqualFold(r.Sender, r.Receiver) {
		errs = append(errs, "sender must differ from receiver")
	}
	if !isPositiveDecimal(r.Amount) {
		errs = append(errs, "amount must be a positive integer string")
	}
	if !isValidHexString(r.PrivateKey) {
		errs = append(errs, "private_key must be a valid 0x-prefixed even-length hex string")
	}
	if r.Mode != "single" && r.Mode != "hybrid" {
		errs = append(errs, "mode must be 'single' or 'hybrid'")
	} else if r.Mode == "hybrid" {
		const prefix = "Hybrid-Secp256k1-"
		if !strings.HasPrefix(r.Algorithm, prefix) {
			errs = append(errs, "hybrid mode requires algorithm prefixed with 'Hybrid-Secp256k1-'")
		} else if !SupportedAlgorithms[strings.TrimPrefix(r.Algorithm, prefix)] {
			errs = append(errs, fmt.Sprintf("unsupported hybrid PQC algorithm %q", r.Algorithm))
		}
	} else if r.Algorithm != "ECDSA" && !SupportedAlgorithms[r.Algorithm] {
		errs = append(errs, fmt.Sprintf("unsupported algorithm %q", r.Algorithm))
	}
	if len(errs) > 0 {
		return fmt.Errorf("validation failed: %s", strings.Join(errs, "; "))
	}
	return nil
}

type VerifyByHashRequest struct {
	TxHash    string `json:"tx_hash"`
	PublicKey string `json:"public_key"`
}

func (r *VerifyByHashRequest) Validate() error {
	var errs []string
	if !isValidHexHash(r.TxHash) {
		errs = append(errs, "tx_hash must be a 0x-prefixed 64-hex-char hash")
	}
	if !isValidHexString(r.PublicKey) {
		errs = append(errs, "public_key must be a valid 0x-prefixed even-length hex string")
	}
	if len(errs) > 0 {
		return fmt.Errorf("validation failed: %s", strings.Join(errs, "; "))
	}
	return nil
}

type VerifyTxRequest struct {
	Sender   string `json:"sender"`
	Receiver string `json:"receiver"`
	Amount   string `json:"amount"`
	Message  string `json:"message"`
	Nonce    uint64 `json:"nonce"`

	Signature string `json:"signature"`
	PublicKey string `json:"public_key"`

	Mode      string `json:"mode"`
	Algorithm string `json:"algorithm"`
}
