package crypto

import (
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"os"
	"path/filepath"
	"time"

	"github.com/ethereum/go-ethereum/crypto/ecies"
	"golang.org/x/crypto/ripemd160"

	"academia-cli/pkg/types"
)

type KeyPair struct {
	PrivateKey *ecdsa.PrivateKey
	PublicKey  *ecdsa.PublicKey
}

func GenerateKeyPair() (*KeyPair, error) {
	privKey, err := ecdsa.GenerateKey(ecdsa.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	return &KeyPair{
		PrivateKey: privKey,
		PublicKey:  &privKey.PublicKey,
	}, nil
}

func LoadPrivateKey(path string) (*KeyPair, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}

	dBytes, err := hex.DecodeString(string(data))
	if err != nil {
		return nil, err
	}

	privKey := new(ecdsa.PrivateKey)
	privKey.PublicKey.Curve = ecdsa.P256()
	privKey.D = new(big.Int).SetBytes(dBytes)
	privKey.PublicKey.X, privKey.PublicKey.Y = privKey.Curve.ScalarBaseMult(dBytes)

	return &KeyPair{
		PrivateKey: privKey,
		PublicKey:  &privKey.PublicKey,
	}, nil
}

func SaveKeyPair(kp *KeyPair, dir string) error {
	privPath := filepath.Join(dir, "private.key")
	pubPath := filepath.Join(dir, "public.key")

	if err := os.WriteFile(privPath, []byte(hex.EncodeToString(kp.PrivateKey.D.Bytes())), 0600); err != nil {
		return err
	}

	if err := os.WriteFile(pubPath, []byte(PublicKeyToHex(kp.PublicKey)), 0644); err != nil {
		return err
	}

	return nil
}

func (kp *KeyPair) Sign(data []byte) (string, error) {
	hash := sha256.Sum256(data)
	r, s, err := ecdsa.Sign(rand.Reader, kp.PrivateKey, hash[:])
	if err != nil {
		return "", err
	}
	signature := append(r.Bytes(), s.Bytes()...)
	return hex.EncodeToString(signature), nil
}

func PublicKeyToHex(pubKey *ecdsa.PublicKey) string {
	return hex.EncodeToString(append(pubKey.X.Bytes(), pubKey.Y.Bytes()...))
}

func HexToPublicKey(hexStr string) (*ecdsa.PublicKey, error) {
	bytes, err := hex.DecodeString(hexStr)
	if err != nil {
		return nil, err
	}

	if len(bytes) != 64 {
		return nil, fmt.Errorf("invalid public key length")
	}

	x := new(big.Int).SetBytes(bytes[:32])
	y := new(big.Int).SetBytes(bytes[32:])

	return &ecdsa.PublicKey{
		Curve: ecdsa.P256(),
		X:     x,
		Y:     y,
	}, nil
}

func EncryptReviewComments(comments *types.ReviewComments, authorPubKeyHex string) (string, error) {
	authorPubKey, err := HexToPublicKey(authorPubKeyHex)
	if err != nil {
		return "", fmt.Errorf("invalid author public key: %w", err)
	}

	commentsJSON, err := json.Marshal(comments)
	if err != nil {
		return "", err
	}

	eciesPub := ecies.ImportECDSAPublic(authorPubKey)
	ciphertext, err := ecies.Encrypt(rand.Reader, eciesPub, commentsJSON, nil, nil)
	if err != nil {
		return "", err
	}

	return hex.EncodeToString(ciphertext), nil
}

func DecryptReviewComments(encryptedHex string, kp *KeyPair) (*types.ReviewComments, error) {
	ciphertext, err := hex.DecodeString(encryptedHex)
	if err != nil {
		return nil, err
	}

	eciesPriv := ecies.ImportECDSA(kp.PrivateKey)
	plaintext, err := eciesPriv.Decrypt(ciphertext, nil, nil)
	if err != nil {
		return nil, err
	}

	var comments types.ReviewComments
	if err := json.Unmarshal(plaintext, &comments); err != nil {
		return nil, err
	}

	return &comments, nil
}

func GenerateDOI(prefix string) string {
	randomBytes := make([]byte, 8)
	rand.Read(randomBytes)
	hash := sha256.Sum256(append(randomBytes, []byte(time.Now().String())...))
	return fmt.Sprintf("%s/%s", prefix, hex.EncodeToString(hash[:8]))
}

func GenerateRandomID(prefix string) string {
	randomBytes := make([]byte, 16)
	rand.Read(randomBytes)
	return fmt.Sprintf("%s-%s", prefix, hex.EncodeToString(randomBytes)[:12])
}

func Hash(data interface{}) (string, error) {
	jsonData, err := json.Marshal(data)
	if err != nil {
		return "", err
	}
	hash := sha256.Sum256(jsonData)
	return hex.EncodeToString(hash[:]), nil
}

func GeneratePeerID(pubKey *ecdsa.PublicKey) string {
	pubKeyBytes := append(pubKey.X.Bytes(), pubKey.Y.Bytes()...)
	sha256Hash := sha256.Sum256(pubKeyBytes)
	ripemd160Hasher := ripemd160.New()
	ripemd160Hasher.Write(sha256Hash[:])
	return hex.EncodeToString(ripemd160Hasher.Sum(nil))
}
