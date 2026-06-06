package main

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"time"

	"github.com/urfave/cli/v2"

	"academia-cli/pkg/client"
	"academia-cli/pkg/crypto"
	"academia-cli/pkg/types"
)

func main() {
	app := &cli.App{
		Name:  "academia-cli",
		Usage: "CLI tool for decentralized academic publishing",
		Commands: []*cli.Command{
			{
				Name:  "publish",
				Usage: "Publish a paper to the network",
				Flags: []cli.Flag{
					&cli.StringFlag{
						Name:     "pdf",
						Usage:    "Path to PDF file",
						Required: true,
					},
					&cli.StringFlag{
						Name:     "metadata",
						Usage:    "Path to metadata JSON file",
						Required: true,
					},
					&cli.StringFlag{
						Name:  "privkey",
						Usage: "Path to private key file",
					},
					&cli.StringFlag{
						Name:  "node",
						Usage: "Node address to broadcast to",
						Value: "localhost:4001",
					},
				},
				Action: publishPaper,
			},
			{
				Name:  "review",
				Usage: "Submit a review for a paper",
				Flags: []cli.Flag{
					&cli.StringFlag{
						Name:     "doi",
						Usage:    "DOI of the paper",
						Required: true,
					},
					&cli.StringFlag{
						Name:     "comments",
						Usage:    "Path to review comments JSON",
						Required: true,
					},
					&cli.IntFlag{
						Name:  "rating",
						Usage: "Rating (1-5)",
						Value: 3,
					},
					&cli.StringFlag{
						Name:  "author-pubkey",
						Usage: "Author's public key for encryption",
					},
				},
				Action: submitReview,
			},
			{
				Name:  "decrypt-review",
				Usage: "Decrypt a review (for authors)",
				Flags: []cli.Flag{
					&cli.StringFlag{
						Name:     "encrypted",
						Usage:    "Encrypted review data",
						Required: true,
					},
					&cli.StringFlag{
						Name:     "privkey",
						Usage:    "Path to private key file",
						Required: true,
					},
				},
				Action: decryptReview,
			},
			{
				Name:  "generate-doi",
				Usage: "Generate a new DOI",
				Flags: []cli.Flag{
					&cli.StringFlag{
						Name:  "prefix",
						Usage: "DOI prefix",
						Value: "10.5281",
					},
				},
				Action: generateDOI,
			},
			{
				Name:  "keygen",
				Usage: "Generate a new key pair",
				Flags: []cli.Flag{
					&cli.StringFlag{
						Name:  "output",
						Usage: "Output directory",
						Value: "./keys",
					},
				},
				Action: generateKeys,
			},
		},
	}

	if err := app.Run(os.Args); err != nil {
		log.Fatal(err)
	}
}

func publishPaper(c *cli.Context) error {
	pdfPath := c.String("pdf")
	metadataPath := c.String("metadata")
	nodeAddr := c.String("node")

	metadataBytes, err := os.ReadFile(metadataPath)
	if err != nil {
		return fmt.Errorf("failed to read metadata: %w", err)
	}

	var metadata types.PaperMetadata
	if err := json.Unmarshal(metadataBytes, &metadata); err != nil {
		return fmt.Errorf("failed to parse metadata: %w", err)
	}

	var kp *crypto.KeyPair
	if privKeyPath := c.String("privkey"); privKeyPath != "" {
		kp, err = crypto.LoadPrivateKey(privKeyPath)
		if err != nil {
			return fmt.Errorf("failed to load private key: %w", err)
		}
	} else {
		kp, err = crypto.GenerateKeyPair()
		if err != nil {
			return fmt.Errorf("failed to generate key pair: %w", err)
		}
	}

	cli := client.NewAcademiaClient(nodeAddr)
	result, err := cli.PublishPaper(pdfPath, &metadata, kp)
	if err != nil {
		return fmt.Errorf("failed to publish paper: %w", err)
	}

	fmt.Printf("Paper published successfully!\n")
	fmt.Printf("DOI: %s\n", result.DOI)
	fmt.Printf("PDF CID: %s\n", result.PDFCID)
	fmt.Printf("Metadata CID: %s\n", result.MetadataCID)
	fmt.Printf("Transaction ID: %s\n", result.TxID)

	return nil
}

func submitReview(c *cli.Context) error {
	doi := c.String("doi")
	commentsPath := c.String("comments")
	rating := c.Int("rating")
	authorPubKey := c.String("author-pubkey")

	commentsBytes, err := os.ReadFile(commentsPath)
	if err != nil {
		return fmt.Errorf("failed to read comments: %w", err)
	}

	var comments types.ReviewComments
	if err := json.Unmarshal(commentsBytes, &comments); err != nil {
		return fmt.Errorf("failed to parse comments: %w", err)
	}

	kp, err := crypto.GenerateKeyPair()
	if err != nil {
		return fmt.Errorf("failed to generate key pair: %w", err)
	}

	encryptedComments, err := crypto.EncryptReviewComments(&comments, authorPubKey)
	if err != nil {
		return fmt.Errorf("failed to encrypt comments: %w", err)
	}

	review := &types.Review{
		ReviewID:          generateReviewID(),
		DOI:               doi,
		EncryptedComments: encryptedComments,
		Rating:            rating,
		ReviewerPubKey:    crypto.PublicKeyToHex(kp.PublicKey),
		Timestamp:         time.Now(),
	}

	fmt.Printf("Review prepared:\n")
	fmt.Printf("Review ID: %s\n", review.ReviewID)
	fmt.Printf("DOI: %s\n", review.DOI)
	fmt.Printf("Rating: %d\n", review.Rating)
	fmt.Printf("Encrypted comments length: %d bytes\n", len(encryptedComments))

	return nil
}

func decryptReview(c *cli.Context) error {
	encryptedData := c.String("encrypted")
	privKeyPath := c.String("privkey")

	kp, err := crypto.LoadPrivateKey(privKeyPath)
	if err != nil {
		return fmt.Errorf("failed to load private key: %w", err)
	}

	comments, err := crypto.DecryptReviewComments(encryptedData, kp)
	if err != nil {
		return fmt.Errorf("failed to decrypt: %w", err)
	}

	output, _ := json.MarshalIndent(comments, "", "  ")
	fmt.Println(string(output))

	return nil
}

func generateDOI(c *cli.Context) error {
	prefix := c.String("prefix")
	doi := crypto.GenerateDOI(prefix)
	fmt.Printf("Generated DOI: %s\n", doi)
	return nil
}

func generateKeys(c *cli.Context) error {
	outputDir := c.String("output")
	if err := os.MkdirAll(outputDir, 0700); err != nil {
		return fmt.Errorf("failed to create output directory: %w", err)
	}

	kp, err := crypto.GenerateKeyPair()
	if err != nil {
		return fmt.Errorf("failed to generate keys: %w", err)
	}

	if err := crypto.SaveKeyPair(kp, outputDir); err != nil {
		return fmt.Errorf("failed to save keys: %w", err)
	}

	fmt.Printf("Key pair generated in: %s\n", outputDir)
	fmt.Printf("Public key: %s\n", crypto.PublicKeyToHex(kp.PublicKey))

	return nil
}

func generateReviewID() string {
	return crypto.GenerateRandomID("rev")
}
