package types

import (
	"time"
)

type PaperMetadata struct {
	DOI         string    `json:"doi"`
	Title       string    `json:"title"`
	Authors     []Author  `json:"authors"`
	Abstract    string    `json:"abstract"`
	Keywords    []string  `json:"keywords"`
	PublishedAt time.Time `json:"published_at"`
	PDFHash     string    `json:"pdf_hash"`
	MetadataHash string   `json:"metadata_hash"`
	Signature   string    `json:"signature"`
	AuthorPubKey string   `json:"author_pubkey"`
}

type Author struct {
	Name    string `json:"name"`
	Email   string `json:"email"`
	Affiliation string `json:"affiliation"`
	PubKey  string `json:"pubkey"`
}

type Review struct {
	ReviewID          string    `json:"review_id"`
	DOI               string    `json:"doi"`
	EncryptedComments string    `json:"encrypted_comments"`
	Rating            int       `json:"rating"`
	ReviewerPubKey    string    `json:"reviewer_pubkey"`
	BlindSig          string    `json:"blind_signature"`
	Timestamp         time.Time `json:"timestamp"`
	CommentsHash      string    `json:"comments_hash"`
	ZKPCommitment     string    `json:"zkp_commitment"`
	ZKPProof          string    `json:"zkp_proof"`
	ZKPThreshold      int64     `json:"zkp_threshold"`
	ZKPVerified       bool      `json:"zkp_verified"`
}

type ReviewComments struct {
	Summary     string `json:"summary"`
	Strengths   string `json:"strengths"`
	Weaknesses  string `json:"weaknesses"`
	Suggestions string `json:"suggestions"`
	Decision    string `json:"decision"`
}

type DOIRecord struct {
	DOI                 string    `json:"doi"`
	PaperCID            string    `json:"paper_cid"`
	MetadataCID         string    `json:"metadata_cid"`
	PDFCID              string    `json:"pdf_cid"`
	RegisteredAt        time.Time `json:"registered_at"`
	OwnerPubKey         string    `json:"owner_pubkey"`
	ReviewCount         int       `json:"review_count"`
	ZKPVerifiedReviews  int       `json:"zkp_verified_reviews"`
	ZKPAggregateHash    string    `json:"zkp_aggregate_hash"`
	ZKPVerificationURL  string    `json:"zkp_verification_url"`
	IsVerifiedPublished bool      `json:"is_verified_published"`
}

type NetworkMessage struct {
	Type      string      `json:"type"`
	Payload   interface{} `json:"payload"`
	PeerID    string      `json:"peer_id"`
	Timestamp time.Time   `json:"timestamp"`
}

type ZKPAggregateAnnounce struct {
	DOI               string    `json:"doi"`
	TotalReviews      int       `json:"total_reviews"`
	PassingReviews    int       `json:"passing_reviews"`
	MinThreshold      int64     `json:"min_threshold"`
	AggregateProof    string    `json:"aggregate_proof"`
	VerificationHash  string    `json:"verification_hash"`
	PublicToken       string    `json:"public_token"`
	AnnouncedAt       time.Time `json:"announced_at"`
	AnnouncerPeerID   string    `json:"announcer_peer_id"`
}

type SeedNodeStats struct {
	NodeID            string    `json:"node_id"`
	StartTime         time.Time `json:"start_time"`
	TotalPinnedPapers int       `json:"total_pinned_papers"`
	TotalBandwidthMB  int64     `json:"total_bandwidth_mb"`
	TotalRequests     int64     `json:"total_requests"`
	HotPapers         []HotPaper `json:"hot_papers"`
	IsSeed            bool      `json:"is_seed"`
	ContributionScore float64   `json:"contribution_score"`
}

type HotPaper struct {
	DOI              string    `json:"doi"`
	PDFCID           string    `json:"pdf_cid"`
	RequestCount     int64     `json:"request_count"`
	BytesServed      int64     `json:"bytes_served"`
	LastRequested    time.Time `json:"last_requested"`
	PopularityScore  float64   `json:"popularity_score"`
	ReviewCount      int       `json:"review_count"`
}

type BandwidthLog struct {
	Timestamp    time.Time `json:"timestamp"`
	CID          string    `json:"cid"`
	BytesTransferred int64  `json:"bytes_transferred"`
	RequestType  string    `json:"request_type"`
	RemotePeer   string    `json:"remote_peer"`
}
