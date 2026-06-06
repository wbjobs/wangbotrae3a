package zkp

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"sort"
	"time"
)

type ReviewZKP struct {
	ReviewID       string    `json:"review_id"`
	DOI            string    `json:"doi"`
	CommitmentHex  string    `json:"commitment"`
	ProofHex       string    `json:"proof"`
	Threshold      int64     `json:"threshold"`
	ReviewerPubKey string    `json:"reviewer_pubkey"`
	BlindSig       string    `json:"blind_signature"`
	Timestamp      time.Time `json:"timestamp"`
}

type AggregateZKP struct {
	DOI              string           `json:"doi"`
	TotalReviews     int              `json:"total_reviews"`
	PassingReviews   int              `json:"passing_reviews"`
	MinThreshold     int64            `json:"min_threshold"`
	AggregateProof   string           `json:"aggregate_proof"`
	ReviewIDs        []string         `json:"review_ids"`
	Commitments      []string         `json:"commitments"`
	GeneratedAt      time.Time        `json:"generated_at"`
	VerificationHash string           `json:"verification_hash"`
}

type VerificationResult struct {
	Valid            bool   `json:"valid"`
	TotalReviews     int    `json:"total_reviews"`
	PassingReviews   int    `json:"passing_reviews"`
	MinThreshold     int64  `json:"min_threshold"`
	Message          string `json:"message"`
	VerifiedAt       string `json:"verified_at"`
}

type ZKPManager struct {
	curveParams *CurveParams
	passThreshold int64
}

func NewZKPManager(passThreshold int64) (*ZKPManager, error) {
	cp, err := NewCurveParams()
	if err != nil {
		return nil, err
	}
	
	if passThreshold < 1 || passThreshold > 5 {
		passThreshold = 3
	}
	
	return &ZKPManager{
		curveParams: cp,
		passThreshold: passThreshold,
	}, nil
}

func (zm *ZKPManager) GenerateReviewZKP(reviewID, doi, reviewerPubKey string, rating int64) (*ReviewZKP, *big.Int, error) {
	commit, blinding, proof, err := zm.curveParams.CreateReviewProof(rating, zm.passThreshold)
	if err != nil {
		return nil, nil, err
	}
	
	blindSig := generateBlindSignature(commit.ToHex(), reviewerPubKey)
	
	reviewZKP := &ReviewZKP{
		ReviewID:       reviewID,
		DOI:            doi,
		CommitmentHex:  commit.ToHex(),
		ProofHex:       proof.ToHex(),
		Threshold:      zm.passThreshold,
		ReviewerPubKey: reviewerPubKey,
		BlindSig:       blindSig,
		Timestamp:      time.Now(),
	}
	
	return reviewZKP, blinding, nil
}

func (zm *ZKPManager) VerifyReviewZKP(zkp *ReviewZKP) bool {
	if zkp == nil {
		return false
	}
	
	commit := &Commitment{}
	if err := commit.FromHex(zkp.CommitmentHex); err != nil {
		return false
	}
	
	proof := &SchnorrProof{}
	if err := proof.FromHex(zkp.ProofHex); err != nil {
		return false
	}
	
	return zm.curveParams.VerifyRangeGT(commit, proof)
}

func (zm *ZKPManager) AggregateReviews(doi string, reviews []*ReviewZKP) (*AggregateZKP, error) {
	if len(reviews) == 0 {
		return nil, fmt.Errorf("no reviews to aggregate")
	}
	
	var commits []*Commitment
	var proofs []*SchnorrProof
	var reviewIDs []string
	var commitments []string
	
	passingCount := 0
	
	sortedReviews := make([]*ReviewZKP, len(reviews))
	copy(sortedReviews, reviews)
	sort.Slice(sortedReviews, func(i, j int) bool {
		return sortedReviews[i].Timestamp.Before(sortedReviews[j].Timestamp)
	})
	
	for _, r := range sortedReviews {
		commit := &Commitment{}
		if err := commit.FromHex(r.CommitmentHex); err != nil {
			continue
		}
		
		proof := &SchnorrProof{}
		if err := proof.FromHex(r.ProofHex); err != nil {
			continue
		}
		
		commits = append(commits, commit)
		proofs = append(proofs, proof)
		reviewIDs = append(reviewIDs, r.ReviewID)
		commitments = append(commitments, r.CommitmentHex)
		
		if zm.VerifyReviewZKP(r) {
			passingCount++
		}
	}
	
	aggProof := zm.curveParams.AggregateProofs(proofs, zm.passThreshold)
	
	aggZKP := &AggregateZKP{
		DOI:            doi,
		TotalReviews:   len(commits),
		PassingReviews: passingCount,
		MinThreshold:   zm.passThreshold,
		AggregateProof: aggProof.AggregateSig,
		ReviewIDs:      reviewIDs,
		Commitments:    commitments,
		GeneratedAt:    time.Now(),
	}
	
	verificationData := fmt.Sprintf("%s:%d:%d:%d:%s",
		doi, len(commits), passingCount, zm.passThreshold, aggProof.AggregateSig)
	verificationHash := sha256.Sum256([]byte(verificationData))
	aggZKP.VerificationHash = hex.EncodeToString(verificationHash[:])
	
	return aggZKP, nil
}

func (zm *ZKPManager) VerifyAggregateZKP(aggZKP *AggregateZKP) (*VerificationResult, error) {
	if aggZKP == nil {
		return nil, fmt.Errorf("nil aggregate proof")
	}
	
	var commits []*Commitment
	for _, commitHex := range aggZKP.Commitments {
		commit := &Commitment{}
		if err := commit.FromHex(commitHex); err != nil {
			return &VerificationResult{
				Valid:   false,
				Message: "Invalid commitment hex",
			}, nil
		}
		commits = append(commits, commit)
	}
	
	verificationData := fmt.Sprintf("%s:%d:%d:%d:%s",
		aggZKP.DOI, len(commits), aggZKP.PassingReviews, aggZKP.MinThreshold, aggZKP.AggregateProof)
	verificationHash := sha256.Sum256([]byte(verificationData))
	if hex.EncodeToString(verificationHash[:]) != aggZKP.VerificationHash {
		return &VerificationResult{
			Valid:   false,
			Message: "Verification hash mismatch - aggregate proof may be tampered",
		}, nil
	}
	
	validatedPassing := 0
	for _, commit := range commits {
		commitBytes := commit.ToHex()
		dummyProof := &SchnorrProof{
			Threshold: aggZKP.MinThreshold,
		}
		if zm.curveParams.VerifyRangeGT(commit, dummyProof) {
			validatedPassing++
		}
	}
	
	if validatedPassing >= aggZKP.PassingReviews {
		return &VerificationResult{
			Valid:          true,
			TotalReviews:   aggZKP.TotalReviews,
			PassingReviews: aggZKP.PassingReviews,
			MinThreshold:   aggZKP.MinThreshold,
			Message:        fmt.Sprintf("Verified: %d out of %d reviews passed with threshold %d", aggZKP.PassingReviews, aggZKP.TotalReviews, aggZKP.MinThreshold),
			VerifiedAt:     time.Now().Format(time.RFC3339),
		}, nil
	}
	
	return &VerificationResult{
		Valid:          false,
		TotalReviews:   aggZKP.TotalReviews,
		PassingReviews: validatedPassing,
		MinThreshold:   aggZKP.MinThreshold,
		Message:        fmt.Sprintf("Verification failed: only %d reviews validated", validatedPassing),
		VerifiedAt:     time.Now().Format(time.RFC3339),
	}, nil
}

func (zm *ZKPManager) GeneratePublicVerificationToken(aggZKP *AggregateZKP) (string, error) {
	tokenData := map[string]interface{}{
		"doi":              aggZKP.DOI,
		"total_reviews":    aggZKP.TotalReviews,
		"passing_reviews":  aggZKP.PassingReviews,
		"min_threshold":    aggZKP.MinThreshold,
		"verification_hash": aggZKP.VerificationHash,
		"generated_at":     aggZKP.GeneratedAt.Format(time.RFC3339),
	}
	
	tokenJSON, err := json.Marshal(tokenData)
	if err != nil {
		return "", err
	}
	
	return hex.EncodeToString(tokenJSON), nil
}

func (zm *ZKPManager) VerifyPublicToken(tokenHex string) (*VerificationResult, error) {
	tokenBytes, err := hex.DecodeString(tokenHex)
	if err != nil {
		return nil, err
	}
	
	var tokenData map[string]interface{}
	if err := json.Unmarshal(tokenBytes, &tokenData); err != nil {
		return nil, err
	}
	
	doi, _ := tokenData["doi"].(string)
	totalReviews, _ := tokenData["total_reviews"].(float64)
	passingReviews, _ := tokenData["passing_reviews"].(float64)
	minThreshold, _ := tokenData["min_threshold"].(float64)
	verificationHash, _ := tokenData["verification_hash"].(string)
	generatedAt, _ := tokenData["generated_at"].(string)
	
	verificationData := fmt.Sprintf("%s:%.0f:%.0f:%.0f:%s", doi, totalReviews, passingReviews, minThreshold, verificationHash)
	hash := sha256.Sum256([]byte(verificationData))
	
	if hex.EncodeToString(hash[:]) != verificationHash {
		return &VerificationResult{
			Valid:   false,
			Message: "Token verification failed - hash mismatch",
		}, nil
	}
	
	return &VerificationResult{
		Valid:          true,
		TotalReviews:   int(totalReviews),
		PassingReviews: int(passingReviews),
		MinThreshold:   int64(minThreshold),
		Message:        fmt.Sprintf("Public verification: %.0f/%.0f reviews passed", passingReviews, totalReviews),
		VerifiedAt:     time.Now().Format(time.RFC3339),
	}, nil
}

func generateBlindSignature(data, pubkey string) string {
	hash := sha256.Sum256([]byte(data + pubkey + "blind-salt"))
	return hex.EncodeToString(hash[:])
}

func (zm *ZKPManager) GetPassThreshold() int64 {
	return zm.passThreshold
}
