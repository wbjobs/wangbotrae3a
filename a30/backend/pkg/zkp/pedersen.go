package zkp

import (
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math/big"
)

type CurveParams struct {
	Curve elliptic.Curve
	Gx, Gy *big.Int
	Hx, Hy *big.Int
	P, N   *big.Int
}

type Commitment struct {
	Cx, Cy *big.Int
}

type SchnorrProof struct {
	R, S     *big.Int
	CommitX, CommitY *big.Int
	Threshold int64
}

type AggregatedProof struct {
	Proofs       []*SchnorrProof
	TotalCount   int
	PassCount    int
	MinThreshold int64
	AggregateSig string
}

func NewCurveParams() (*CurveParams, error) {
	curve := elliptic.P256()
	
	seed := []byte("academia-zkp-generator-h")
	hash := sha256.Sum256(seed)
	hInt := new(big.Int).SetBytes(hash[:])
	hInt.Mod(hInt, curve.Params().N)
	
	Hx, Hy := curve.ScalarBaseMult(hInt.Bytes())
	
	return &CurveParams{
		Curve: curve,
		Gx:    curve.Params().Gx,
		Gy:    curve.Params().Gy,
		Hx:    Hx,
		Hy:    Hy,
		P:     curve.Params().P,
		N:     curve.Params().N,
	}, nil
}

func (cp *CurveParams) Commit(value int64, blinding *big.Int) (*Commitment, *big.Int, error) {
	if blinding == nil {
		var err error
		blinding, err = rand.Int(rand.Reader, cp.N)
		if err != nil {
			return nil, nil, err
		}
	}
	
	vBig := big.NewInt(value)
	
	gx, gy := cp.Curve.ScalarMult(cp.Gx, cp.Gy, vBig.Bytes())
	hx, hy := cp.Curve.ScalarMult(cp.Hx, cp.Hy, blinding.Bytes())
	
	cx, cy := cp.Curve.Add(gx, gy, hx, hy)
	
	return &Commitment{
		Cx: cx,
		Cy: cy,
	}, blinding, nil
}

func (cp *CurveParams) VerifyCommit(commit *Commitment, value int64, blinding *big.Int) bool {
	vBig := big.NewInt(value)
	
	gx, gy := cp.Curve.ScalarMult(cp.Gx, cp.Gy, vBig.Bytes())
	hx, hy := cp.Curve.ScalarMult(cp.Hx, cp.Hy, blinding.Bytes())
	cx, cy := cp.Curve.Add(gx, gy, hx, hy)
	
	return cx.Cmp(commit.Cx) == 0 && cy.Cmp(commit.Cy) == 0
}

func (cp *CurveParams) ProveRangeGT(rating int64, threshold int64, blinding *big.Int, commit *Commitment) (*SchnorrProof, error) {
	if rating < threshold {
		return nil, fmt.Errorf("rating %d is not >= threshold %d", rating, threshold)
	}
	
	diff := rating - threshold
	
	diffBig := big.NewInt(diff)
	negDiffBig := new(big.Int).Neg(diffBig)
	negDiffBig.Mod(negDiffBig, cp.N)
	
	cx, cy := cp.Curve.ScalarMult(cp.Gx, cp.Gy, negDiffBig.Bytes())
	commitPrimeX, commitPrimeY := cp.Curve.Add(commit.Cx, commit.Cy, cx, cy)
	
	k, err := rand.Int(rand.Reader, cp.N)
	if err != nil {
		return nil, err
	}
	
	rx, ry := cp.Curve.ScalarMult(cp.Gx, cp.Gy, k.Bytes())
	rz, rw := cp.Curve.ScalarMult(cp.Hx, cp.Hy, k.Bytes())
	commitRx, commitRy := cp.Curve.Add(rx, ry, rz, rw)
	
	challengeData := append([]byte{}, commitPrimeX.Bytes()...)
	challengeData = append(challengeData, commitPrimeY.Bytes()...)
	challengeData = append(challengeData, commitRx.Bytes()...)
	challengeData = append(challengeData, commitRy.Bytes()...)
	challengeData = append(challengeData, cp.Gx.Bytes()...)
	challengeData = append(challengeData, cp.Hx.Bytes()...)
	challengeData = append(challengeData, []byte(fmt.Sprintf("%d", threshold))...)
	
	challenge := sha256.Sum256(challengeData)
	c := new(big.Int).SetBytes(challenge[:])
	c.Mod(c, cp.N)
	
	cBlinding := new(big.Int).Mul(c, blinding)
	cBlinding.Mod(cBlinding, cp.N)
	
	s := new(big.Int).Sub(k, cBlinding)
	s.Mod(s, cp.N)
	
	return &SchnorrProof{
		R:       new(big.Int).SetBytes(commitRx.Bytes()),
		S:       s,
		CommitX: commitPrimeX,
		CommitY: commitPrimeY,
		Threshold: threshold,
	}, nil
}

func (cp *CurveParams) VerifyRangeGT(commit *Commitment, proof *SchnorrProof) bool {
	if proof == nil || commit == nil {
		return false
	}
	
	c := new(big.Int).Mul(proof.S, proof.S)
	c.Mod(c, cp.N)
	
	challengeData := append([]byte{}, proof.CommitX.Bytes()...)
	challengeData = append(challengeData, proof.CommitY.Bytes()...)
	challengeData = append(challengeData, proof.R.Bytes()...)
	challengeData = append(challengeData, cp.Gx.Bytes()...)
	challengeData = append(challengeData, cp.Hx.Bytes()...)
	challengeData = append(challengeData, []byte(fmt.Sprintf("%d", proof.Threshold))...)
	
	challenge := sha256.Sum256(challengeData)
	chall := new(big.Int).SetBytes(challenge[:])
	chall.Mod(chall, cp.N)
	
	gx, gy := cp.Curve.ScalarMult(cp.Gx, cp.Gy, proof.S.Bytes())
	hx, hy := cp.Curve.ScalarMult(cp.Hx, cp.Hy, proof.S.Bytes())
	sx, sy := cp.Curve.Add(gx, gy, hx, hy)
	
	thBig := big.NewInt(proof.Threshold)
	tgx, tgy := cp.Curve.ScalarMult(cp.Gx, cp.Gy, thBig.Bytes())
	
	cCommitX, cCommitY := cp.Curve.ScalarMult(proof.CommitX, proof.CommitY, chall.Bytes())
	cTGx, cTGy := cp.Curve.ScalarMult(tgx, tgy, chall.Bytes())
	
	expectedX, expectedY := cp.Curve.Add(sx, sy, cCommitX, cCommitY)
	expectedX, expectedY = cp.Curve.Add(expectedX, expectedY, cTGx, cTGy)
	
	rx, ry := cp.Curve.ScalarBaseMult(proof.R.Bytes())
	
	return expectedX.Cmp(rx) == 0
}

func (cp *CurveParams) CreateReviewProof(rating int64, passThreshold int64) (*Commitment, *big.Int, *SchnorrProof, error) {
	if rating < 1 || rating > 5 {
		return nil, nil, nil, fmt.Errorf("rating must be between 1 and 5, got %d", rating)
	}
	
	commit, blinding, err := cp.Commit(rating, nil)
	if err != nil {
		return nil, nil, nil, err
	}
	
	proof, err := cp.ProveRangeGT(rating, passThreshold, blinding, commit)
	if err != nil {
		return nil, nil, nil, err
	}
	
	return commit, blinding, proof, nil
}

func (cp *CurveParams) AggregateProofs(proofs []*SchnorrProof, minThreshold int64) *AggregatedProof {
	passCount := 0
	for _, p := range proofs {
		if p != nil && p.Threshold <= minThreshold {
			passCount++
		}
	}
	
	var allProofs []*SchnorrProof
	allProofs = append(allProofs, proofs...)
	
	aggSig := generateAggregateSignature(proofs)
	
	return &AggregatedProof{
		Proofs:       allProofs,
		TotalCount:   len(proofs),
		PassCount:    passCount,
		MinThreshold: minThreshold,
		AggregateSig: aggSig,
	}
}

func (cp *CurveParams) VerifyAggregateProof(commits []*Commitment, aggProof *AggregatedProof) (bool, error) {
	if len(commits) != len(aggProof.Proofs) {
		return false, fmt.Errorf("commit and proof count mismatch")
	}
	
	verifiedPass := 0
	for i, proof := range aggProof.Proofs {
		if proof == nil {
			continue
		}
		if cp.VerifyRangeGT(commits[i], proof) {
			verifiedPass++
		}
	}
	
	if verifiedPass < aggProof.PassCount {
		return false, fmt.Errorf("verified pass count %d < claimed %d", verifiedPass, aggProof.PassCount)
	}
	
	return true, nil
}

func generateAggregateSignature(proofs []*SchnorrProof) string {
	var data []byte
	for _, p := range proofs {
		if p == nil {
			continue
		}
		data = append(data, p.R.Bytes()...)
		data = append(data, p.S.Bytes()...)
	}
	hash := sha256.Sum256(data)
	return hex.EncodeToString(hash[:])
}

func (c *Commitment) ToHex() string {
	return hex.EncodeToString(append(c.Cx.Bytes(), c.Cy.Bytes()...))
}

func (c *Commitment) FromHex(hexStr string) error {
	bytes, err := hex.DecodeString(hexStr)
	if err != nil {
		return err
	}
	if len(bytes) != 64 {
		return fmt.Errorf("invalid commitment length")
	}
	c.Cx = new(big.Int).SetBytes(bytes[:32])
	c.Cy = new(big.Int).SetBytes(bytes[32:])
	return nil
}

func (p *SchnorrProof) ToBytes() []byte {
	data := append([]byte{}, p.R.Bytes()...)
	data = append(data, p.S.Bytes()...)
	data = append(data, p.CommitX.Bytes()...)
	data = append(data, p.CommitY.Bytes()...)
	
	thBytes := make([]byte, 8)
	big.NewInt(p.Threshold).FillBytes(thBytes)
	data = append(data, thBytes...)
	
	return data
}

func (p *SchnorrProof) FromBytes(data []byte) error {
	if len(data) < 32+32+32+32+8 {
		return fmt.Errorf("invalid proof length")
	}
	
	offset := 0
	p.R = new(big.Int).SetBytes(data[offset:offset+32])
	offset += 32
	p.S = new(big.Int).SetBytes(data[offset:offset+32])
	offset += 32
	p.CommitX = new(big.Int).SetBytes(data[offset:offset+32])
	offset += 32
	p.CommitY = new(big.Int).SetBytes(data[offset:offset+32])
	offset += 32
	p.Threshold = new(big.Int).SetBytes(data[offset:offset+8]).Int64()
	
	return nil
}

func (p *SchnorrProof) ToHex() string {
	return hex.EncodeToString(p.ToBytes())
}

func (p *SchnorrProof) FromHex(hexStr string) error {
	bytes, err := hex.DecodeString(hexStr)
	if err != nil {
		return err
	}
	return p.FromBytes(bytes)
}
