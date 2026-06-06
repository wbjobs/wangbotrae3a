package crypto

import (
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math/big"

	"github.com/ethereum/go-ethereum/crypto/ecies"
	"golang.org/x/crypto/ripemd160"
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

func LoadPrivateKeyFromD(dBytes []byte) (*KeyPair, error) {
	curve := ecdsa.P256()
	privKey := new(ecdsa.PrivateKey)
	privKey.Curve = curve
	privKey.D = new(big.Int).SetBytes(dBytes)
	privKey.PublicKey.Curve = curve
	privKey.PublicKey.X, privKey.PublicKey.Y = curve.ScalarBaseMult(dBytes)
	return &KeyPair{
		PrivateKey: privKey,
		PublicKey:  &privKey.PublicKey,
	}, nil
}

func (kp *KeyPair) EncryptECIES(pubKey *ecdsa.PublicKey, plaintext []byte) ([]byte, error) {
	eciesPub := ecies.ImportECDSAPublic(pubKey)
	return ecies.Encrypt(rand.Reader, eciesPub, plaintext, nil, nil)
}

func (kp *KeyPair) DecryptECIES(ciphertext []byte) ([]byte, error) {
	eciesPriv := ecies.ImportECDSA(kp.PrivateKey)
	return eciesPriv.Decrypt(ciphertext, nil, nil)
}

func (kp *KeyPair) Sign(data []byte) ([]byte, error) {
	hash := sha256.Sum256(data)
	r, s, err := ecdsa.Sign(rand.Reader, kp.PrivateKey, hash[:])
	if err != nil {
		return nil, err
	}
	
	signature := append(r.Bytes(), s.Bytes()...)
	return signature, nil
}

func VerifySignature(pubKey *ecdsa.PublicKey, data, signature []byte) bool {
	if len(signature) != 64 {
		return false
	}
	
	hash := sha256.Sum256(data)
	r := new(big.Int).SetBytes(signature[:32])
	s := new(big.Int).SetBytes(signature[32:])
	return ecdsa.Verify(pubKey, hash[:], r, s)
}

type BlindSigner struct {
	KeyPair *KeyPair
}

func NewBlindSigner(kp *KeyPair) *BlindSigner {
	return &BlindSigner{KeyPair: kp}
}

func (bs *BlindSigner) BlindMessage(message []byte) ([]byte, []byte, error) {
	k, err := rand.Int(rand.Reader, bs.KeyPair.PrivateKey.Curve.Params().N)
	if err != nil {
		return nil, nil, err
	}
	
	blindingFactor := new(big.Int).Set(k)
	blindedMessage := new(big.Int).SetBytes(bs.KeyPair.PublicKey.X)
	blindedMessage.Mul(blindedMessage, blindingFactor)
	blindedMessage.Mod(blindedMessage, bs.KeyPair.PrivateKey.Curve.Params().N)
	
	return blindedMessage.Bytes(), blindingFactor.Bytes(), nil
}

func (bs *BlindSigner) SignBlinded(blindedMessage []byte) ([]byte, error) {
	msgInt := new(big.Int).SetBytes(blindedMessage)
	signature := new(big.Int).Exp(msgInt, bs.KeyPair.PrivateKey.D, bs.KeyPair.PrivateKey.Curve.Params().N)
	return signature.Bytes(), nil
}

func (bs *BlindSigner) UnblindSignature(blindedSig, blindingFactor []byte, pubKey *ecdsa.PublicKey) []byte {
	sigInt := new(big.Int).SetBytes(blindedSig)
	factorInt := new(big.Int).SetBytes(blindingFactor)
	factorInt.ModInverse(factorInt, bs.KeyPair.PrivateKey.Curve.Params().N)
	
	unblindedSig := new(big.Int).Mul(sigInt, factorInt)
	unblindedSig.Mod(unblindedSig, bs.KeyPair.PrivateKey.Curve.Params().N)
	return unblindedSig.Bytes()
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

func PublicKeyToHex(pubKey *ecdsa.PublicKey) string {
	return hex.EncodeToString(append(pubKey.X.Bytes(), pubKey.Y.Bytes()...)
}

func HexToPublicKey(hexStr string) (*ecdsa.PublicKey, error) {
	bytes, err := hex.DecodeString(hexStr)
	if err != nil {
		return nil, err
	}
	
	x := new(big.Int).SetBytes(bytes[:32])
	y := new(big.Int).SetBytes(bytes[32:])
	
	return &ecdsa.PublicKey{
		Curve: ecdsa.P256(),
		X:     x,
		Y:     y,
	}, nil
}
