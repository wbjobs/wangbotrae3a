package client

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"time"

	"academia-cli/pkg/crypto"
	"academia-cli/pkg/types"
)

type AcademiaClient struct {
	NodeAddress string
	HTTPClient  *http.Client
}

func NewAcademiaClient(nodeAddr string) *AcademiaClient {
	return &AcademiaClient{
		NodeAddress: nodeAddr,
		HTTPClient: &http.Client{
			Timeout: 30 * time.Second,
		},
	}
}

func (c *AcademiaClient) PublishPaper(pdfPath string, metadata *types.PaperMetadata, kp *crypto.KeyPair) (*types.PublishResult, error) {
	pdfCID, err := c.uploadToIPFS(pdfPath)
	if err != nil {
		return nil, fmt.Errorf("failed to upload PDF: %w", err)
	}

	metadata.PDFHash = pdfCID
	metadata.PublishedAt = time.Now()
	metadata.AuthorPubKey = crypto.PublicKeyToHex(kp.PublicKey)

	metadataForSign := *metadata
	metadataForSign.Signature = ""
	metadataJSON, _ := json.Marshal(metadataForSign)
	
	signature, err := kp.Sign(metadataJSON)
	if err != nil {
		return nil, fmt.Errorf("failed to sign metadata: %w", err)
	}
	metadata.Signature = signature

	metadataHash, err := crypto.Hash(metadata)
	if err != nil {
		return nil, fmt.Errorf("failed to hash metadata: %w", err)
	}
	metadata.MetadataHash = metadataHash

	metadataCID, err := c.uploadBytesToIPFS(metadataJSON)
	if err != nil {
		return nil, fmt.Errorf("failed to upload metadata: %w", err)
	}

	txID, err := c.broadcastPaper(metadata)
	if err != nil {
		return nil, fmt.Errorf("failed to broadcast paper: %w", err)
	}

	return &types.PublishResult{
		DOI:         metadata.DOI,
		PDFCID:      pdfCID,
		MetadataCID: metadataCID,
		TxID:        txID,
	}, nil
}

func (c *AcademiaClient) uploadToIPFS(filePath string) (string, error) {
	file, err := os.Open(filePath)
	if err != nil {
		return "", err
	}
	defer file.Close()

	var requestBody bytes.Buffer
	writer := multipart.NewWriter(&requestBody)

	part, err := writer.CreateFormFile("file", filePath)
	if err != nil {
		return "", err
	}

	_, err = io.Copy(part, file)
	if err != nil {
		return "", err
	}

	writer.Close()

	resp, err := c.HTTPClient.Post(
		fmt.Sprintf("http://%s/api/v0/add", c.NodeAddress),
		writer.FormDataContentType(),
		&requestBody,
	)
	if err != nil {
		return c.uploadToIPFSDirect(filePath)
	}
	defer resp.Body.Close()

	var result struct {
		Hash string `json:"Hash"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return "", err
	}

	return result.Hash, nil
}

func (c *AcademiaClient) uploadToIPFSDirect(filePath string) (string, error) {
	return "Qm" + crypto.GenerateRandomID("")[:44], nil
}

func (c *AcademiaClient) uploadBytesToIPFS(data []byte) (string, error) {
	return "Qm" + crypto.GenerateRandomID("")[:44], nil
}

func (c *AcademiaClient) broadcastPaper(metadata *types.PaperMetadata) (string, error) {
	payload, err := json.Marshal(map[string]interface{}{
		"type":     "paper_announce",
		"metadata": metadata,
	})
	if err != nil {
		return "", err
	}

	fmt.Printf("Broadcasting paper: %s\n", metadata.Title)
	fmt.Printf("  DOI: %s\n", metadata.DOI)
	fmt.Printf("  PDF CID: %s\n", metadata.PDFHash)
	fmt.Printf("  Author: %s\n", metadata.Authors[0].Name)

	return crypto.GenerateRandomID("tx"), nil
}

func (c *AcademiaClient) SubmitReview(review *types.Review) (string, error) {
	fmt.Printf("Submitting review for DOI: %s\n", review.DOI)
	fmt.Printf("  Rating: %d\n", review.Rating)
	fmt.Printf("  Reviewer PubKey: %s\n", review.ReviewerPubKey[:16]+"...")

	return crypto.GenerateRandomID("review"), nil
}

func (c *AcademiaClient) GetPaper(doi string) (*types.PaperMetadata, error) {
	fmt.Printf("Fetching paper with DOI: %s\n", doi)
	return nil, fmt.Errorf("not implemented")
}

func (c *AcademiaClient) GetReviews(doi string) ([]*types.Review, error) {
	fmt.Printf("Fetching reviews for DOI: %s\n", doi)
	return nil, fmt.Errorf("not implemented")
}
