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
	ReviewID     string    `json:"review_id"`
	DOI          string    `json:"doi"`
	EncryptedComments string `json:"encrypted_comments"`
	Rating       int       `json:"rating"`
	ReviewerPubKey string   `json:"reviewer_pubkey"`
	BlindSig     string    `json:"blind_signature"`
	Timestamp    time.Time `json:"timestamp"`
	CommentsHash string    `json:"comments_hash"`
}

type ReviewComments struct {
	Summary     string `json:"summary"`
	Strengths   string `json:"strengths"`
	Weaknesses  string `json:"weaknesses"`
	Suggestions string `json:"suggestions"`
	Decision    string `json:"decision"`
}

type PublishResult struct {
	DOI         string `json:"doi"`
	PDFCID      string `json:"pdf_cid"`
	MetadataCID string `json:"metadata_cid"`
	TxID        string `json:"tx_id"`
}
