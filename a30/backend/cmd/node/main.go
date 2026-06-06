package main

import (
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/libp2p/go-libp2p/p2p/protocol/pubsub"
	"github.com/urfave/cli/v2"

	"academia-p2p/pkg/api"
	"academia-p2p/pkg/crypto"
	"academia-p2p/pkg/ipfs"
	"academia-p2p/pkg/p2p"
	"academia-p2p/pkg/seed"
	"academia-p2p/pkg/storage"
	"academia-p2p/pkg/types"
	"academia-p2p/pkg/zkp"
)

type AcademiaNode struct {
	P2PNode   *p2p.Node
	IPFSStore *ipfs.IPFSStore
	DOIStore  *storage.DOIStore
	APIServer *api.Server
	ZKPMan    *zkp.ZKPManager
	SeedNode  *seed.SeedNode
	KeyPair   *crypto.KeyPair
	DataDir   string
}

func main() {
	app := &cli.App{
		Name:  "academia-node",
		Usage: "Decentralized academic paper publishing node",
		Commands: []*cli.Command{
			{
				Name:  "start",
				Usage: "Start the academia node",
				Flags: []cli.Flag{
					&cli.IntFlag{
						Name:  "port",
						Value: 4001,
						Usage: "P2P TCP port to listen on",
					},
					&cli.IntFlag{
						Name:  "ws-port",
						Value: 4002,
						Usage: "P2P WebSocket port to listen on",
					},
					&cli.IntFlag{
						Name:  "api-port",
						Value: 8080,
						Usage: "HTTP API port",
					},
					&cli.StringFlag{
						Name:  "datadir",
						Value: "./data",
						Usage: "Data directory",
					},
					&cli.StringFlag{
						Name:  "ipfs-api",
						Value: "localhost:5001",
						Usage: "IPFS API address",
					},
					&cli.StringSliceFlag{
						Name:  "bootstrap",
						Usage: "Bootstrap peer multiaddrs",
					},
					&cli.BoolFlag{
						Name:  "seed",
						Usage: "Run as seed/bootstrap node (enables relay)",
						Value: false,
					},
					&cli.Int64Flag{
						Name:  "zkp-threshold",
						Value: 3,
						Usage: "Minimum rating to pass ZKP verification (1-5)",
					},
				},
				Action: startNode,
			},
			{
				Name:  "sync",
				Usage: "Run as a long-term seed node contributing bandwidth to the network",
				Flags: []cli.Flag{
					&cli.StringFlag{
						Name:  "datadir",
						Value: "./data",
						Usage: "Data directory",
					},
					&cli.IntFlag{
						Name:  "port",
						Value: 4001,
						Usage: "P2P port",
					},
					&cli.IntFlag{
						Name:  "ws-port",
						Value: 4002,
						Usage: "WebSocket port",
					},
					&cli.IntFlag{
						Name:  "api-port",
						Value: 8080,
						Usage: "API port",
					},
					&cli.StringFlag{
						Name:  "ipfs-api",
						Value: "localhost:5001",
						Usage: "IPFS API address",
					},
					&cli.IntFlag{
						Name:  "max-papers",
						Value: 100,
						Usage: "Maximum number of hot papers to seed",
					},
					&cli.StringSliceFlag{
						Name:  "bootstrap",
						Usage: "Bootstrap peer multiaddrs",
					},
				},
				Action: runSeedNode,
			},
			{
				Name:  "generate-keys",
				Usage: "Generate a new key pair",
				Flags: []cli.Flag{
					&cli.StringFlag{
						Name:  "output",
						Value: "./keys",
						Usage: "Output directory for keys",
					},
				},
				Action: generateKeys,
			},
			{
				Name:  "verify-zkp",
				Usage: "Verify ZKP aggregate proof for a paper (author-only verification without decryption)",
				Flags: []cli.Flag{
					&cli.StringFlag{
						Name:     "doi",
						Usage:    "DOI of the paper to verify",
						Required: true,
					},
					&cli.StringFlag{
						Name:  "datadir",
						Value: "./data",
						Usage: "Data directory",
					},
				},
				Action: verifyZKPAggregate,
			},
		},
	}

	if err := app.Run(os.Args); err != nil {
		log.Fatal(err)
	}
}

func startNode(c *cli.Context) error {
	port := c.Int("port")
	wsPort := c.Int("ws-port")
	apiPort := c.Int("api-port")
	dataDir := c.String("datadir")
	ipfsAPI := c.String("ipfs-api")
	bootstrapPeers := c.StringSlice("bootstrap")
	isSeed := c.Bool("seed")
	zkpThreshold := c.Int64("zkp-threshold")

	if err := os.MkdirAll(dataDir, 0755); err != nil {
		return fmt.Errorf("failed to create data directory: %w", err)
	}

	kp, err := loadOrCreateKeys(dataDir)
	if err != nil {
		return fmt.Errorf("failed to load keys: %w", err)
	}

	zkpMan, err := zkp.NewZKPManager(zkpThreshold)
	if err != nil {
		return fmt.Errorf("failed to create ZKP manager: %w", err)
	}

	bootstrapConfig := p2p.BootstrapConfig{
		Peers:   bootstrapPeers,
		IsSeed:  isSeed,
		Period:  5 * time.Minute,
		Timeout: 30 * time.Second,
	}

	node, err := p2p.NewNode(port, wsPort, bootstrapConfig)
	if err != nil {
		return fmt.Errorf("failed to create P2P node: %w", err)
	}
	defer node.Stop()

	ipfsStore, err := ipfs.NewIPFSStore(ipfsAPI, dataDir)
	if err != nil {
		log.Printf("Warning: failed to connect to IPFS: %v", err)
	}

	doiStore, err := storage.NewDOIStore(dataDir)
	if err != nil {
		return fmt.Errorf("failed to create DOI store: %w", err)
	}
	defer doiStore.Close()

	academiaNode := &AcademiaNode{
		P2PNode:   node,
		IPFSStore: ipfsStore,
		DOIStore:  doiStore,
		ZKPMan:    zkpMan,
		KeyPair:   kp,
		DataDir:   dataDir,
	}

	academiaNode.setupHandlers()
	academiaNode.startMessageLoop()

	apiServer := api.NewServer(node, ipfsStore, doiStore, apiPort)
	academiaNode.APIServer = apiServer

	go func() {
		if err := apiServer.Start(); err != nil {
			log.Printf("API server error: %v", err)
		}
	}()

	fmt.Printf("Node started with ID: %s\n", node.ID())
	fmt.Println("Listening on addresses:")
	for _, addr := range node.FullAddrs() {
		fmt.Printf("  %s\n", addr)
	}
	fmt.Printf("\nHTTP API: http://localhost:%d/api/v1/status\n", apiPort)
	fmt.Printf("IPFS Proxy: http://localhost:%d/api/v1/ipfs/cat/<cid>\n", apiPort)
	fmt.Printf("ZKP Pass Threshold: %.0f/5\n", float64(zkpThreshold))

	if isSeed {
		fmt.Println("\nRunning as SEED node (relay enabled)")
		fmt.Println("Other nodes can use this address as bootstrap peer:")
		for _, addr := range node.FullAddrs() {
			fmt.Printf("  --bootstrap %s\n", addr)
		}
	}

	fmt.Println("\nPress Ctrl+C to stop")

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	fmt.Println("\nShutting down...")
	return nil
}

func runSeedNode(c *cli.Context) error {
	port := c.Int("port")
	wsPort := c.Int("ws-port")
	apiPort := c.Int("api-port")
	dataDir := c.String("datadir")
	ipfsAPI := c.String("ipfs-api")
	bootstrapPeers := c.StringSlice("bootstrap")
	maxPapers := c.Int("max-papers")

	if err := os.MkdirAll(dataDir, 0755); err != nil {
		return fmt.Errorf("failed to create data directory: %w", err)
	}

	kp, err := loadOrCreateKeys(dataDir)
	if err != nil {
		return fmt.Errorf("failed to load keys: %w", err)
	}

	zkpMan, err := zkp.NewZKPManager(3)
	if err != nil {
		return fmt.Errorf("failed to create ZKP manager: %w", err)
	}

	bootstrapConfig := p2p.BootstrapConfig{
		Peers:   bootstrapPeers,
		IsSeed:  true,
		Period:  5 * time.Minute,
		Timeout: 30 * time.Second,
	}

	node, err := p2p.NewNode(port, wsPort, bootstrapConfig)
	if err != nil {
		return fmt.Errorf("failed to create P2P node: %w", err)
	}
	defer node.Stop()

	ipfsStore, err := ipfs.NewIPFSStore(ipfsAPI, dataDir)
	if err != nil {
		log.Printf("Warning: failed to connect to IPFS: %v", err)
	}

	doiStore, err := storage.NewDOIStore(dataDir)
	if err != nil {
		return fmt.Errorf("failed to create DOI store: %w", err)
	}
	defer doiStore.Close()

	seedNode, err := seed.NewSeedNode(node, ipfsStore, doiStore, dataDir, maxPapers)
	if err != nil {
		return fmt.Errorf("failed to create seed node: %w", err)
	}

	academiaNode := &AcademiaNode{
		P2PNode:   node,
		IPFSStore: ipfsStore,
		DOIStore:  doiStore,
		ZKPMan:    zkpMan,
		SeedNode:  seedNode,
		KeyPair:   kp,
		DataDir:   dataDir,
	}

	academiaNode.setupHandlers()
	academiaNode.startMessageLoop()

	apiServer := api.NewServer(node, ipfsStore, doiStore, apiPort)
	academiaNode.APIServer = apiServer

	go func() {
		if err := apiServer.Start(); err != nil {
			log.Printf("API server error: %v", err)
		}
	}()

	go seedNode.Start()

	fmt.Printf("=== SEED NODE STARTED ===\n")
	fmt.Printf("Node ID: %s\n", node.ID())
	fmt.Println("Listening on addresses:")
	for _, addr := range node.FullAddrs() {
		fmt.Printf("  %s\n", addr)
	}
	fmt.Printf("\nMax Hot Papers to Seed: %d\n", maxPapers)
	fmt.Printf("\nOther nodes can connect using:\n")
	for _, addr := range node.FullAddrs() {
		fmt.Printf("  academia-node start --bootstrap %s\n", addr)
	}

	fmt.Println("\nSeed mode active - contributing bandwidth to the network.")
	fmt.Println("Press Ctrl+C to stop")

	go func() {
		ticker := time.NewTicker(30 * time.Minute)
		defer ticker.Stop()

		for range ticker.C {
			stats := seedNode.GetStats()
			fmt.Printf("\n=== Seed Node Stats ===\n")
			fmt.Printf("Uptime: %v\n", time.Since(seedNode.StartTime))
			fmt.Printf("Pinned Papers: %d\n", stats.TotalPinnedPapers)
			fmt.Printf("Total Bandwidth Served: %.2f MB\n", float64(stats.TotalBandwidthMB))
			fmt.Printf("Total Requests: %d\n", stats.TotalRequests)
			fmt.Printf("Contribution Score: %.2f\n", stats.ContributionScore)
			if len(stats.HotPapers) > 0 {
				fmt.Printf("Top Hot Papers:\n")
				for i, hp := range stats.HotPapers {
					if i >= 3 {
						break
					}
					fmt.Printf("  %d. %s - %d requests, %.1f MB served\n",
						i+1, hp.DOI, hp.RequestCount, float64(hp.BytesServed)/1024/1024)
				}
			}
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	seedNode.Stop()

	fmt.Println("\nFinal Seed Node Stats:")
	stats := seedNode.GetStats()
	fmt.Printf("Total Bandwidth Served: %.2f MB\n", float64(stats.TotalBandwidthMB))
	fmt.Printf("Total Requests: %d\n", stats.TotalRequests)
	fmt.Printf("Pinned Papers: %d\n", stats.TotalPinnedPapers)
	fmt.Println("\nThank you for contributing to the network!")

	return nil
}

func (n *AcademiaNode) setupHandlers() {
	n.P2PNode.RegisterHandler("paper_announce", n.handlePaperAnnounce)
	n.P2PNode.RegisterHandler("review_submit", n.handleReviewSubmit)
	n.P2PNode.RegisterHandler("zkp_aggregate", n.handleZKPAggregate)
}

func (n *AcademiaNode) startMessageLoop() {
	n.P2PNode.StartMessageLoop(func(msg *pubsub.Message) {
		var netMsg types.NetworkMessage
		if err := json.Unmarshal(msg.Data, &netMsg); err != nil {
			log.Printf("Failed to unmarshal pubsub message: %v", err)
			return
		}

		switch netMsg.Type {
		case "paper_announce":
			log.Printf("Received paper announcement from %s", netMsg.PeerID)
		case "review_submit":
			log.Printf("Received review from %s", netMsg.PeerID)
		case "zkp_aggregate":
			log.Printf("Received ZKP aggregate from %s", netMsg.PeerID)
		}
	})
}

func (n *AcademiaNode) handlePaperAnnounce(from peer.ID, payload []byte) error {
	var metadata types.PaperMetadata
	if err := json.Unmarshal(payload, &metadata); err != nil {
		return err
	}

	exists, err := n.DOIStore.DOIIsRegistered(metadata.DOI)
	if err != nil {
		return err
	}
	if exists {
		log.Printf("DOI %s already registered, ignoring", metadata.DOI)
		return nil
	}

	record := &types.DOIRecord{
		DOI:          metadata.DOI,
		PaperCID:     metadata.MetadataHash,
		MetadataCID:  metadata.MetadataHash,
		PDFCID:       metadata.PDFHash,
		RegisteredAt: time.Now(),
		OwnerPubKey:  metadata.AuthorPubKey,
		ReviewCount:  0,
	}

	if err := n.DOIStore.SaveDOIRecord(record); err != nil {
		return err
	}

	if n.SeedNode != nil {
		go n.SeedNode.OnPaperAnnounced(record)
	}

	if n.IPFSStore != nil {
		log.Printf("Replicating paper %s to local IPFS node...", metadata.DOI)
		go func() {
			if err := n.IPFSStore.ReplicatePaper(record); err != nil {
				log.Printf("Failed to replicate paper %s: %v", metadata.DOI, err)
			}
		}()
	}

	return nil
}

func (n *AcademiaNode) handleReviewSubmit(from peer.ID, payload []byte) error {
	var review types.Review
	if err := json.Unmarshal(payload, &review); err != nil {
		return err
	}

	if n.ZKPMan != nil && review.Rating > 0 {
		zkpReview, _, err := n.ZKPMan.GenerateReviewZKP(
			review.ReviewID,
			review.DOI,
			review.ReviewerPubKey,
			int64(review.Rating),
		)
		if err == nil {
			review.ZKPCommitment = zkpReview.CommitmentHex
			review.ZKPProof = zkpReview.ProofHex
			review.ZKPThreshold = zkpReview.Threshold
			review.ZKPVerified = n.ZKPMan.VerifyReviewZKP(zkpReview)
			log.Printf("ZKP proof generated for review %s (verified: %v)", review.ReviewID, review.ZKPVerified)
		} else {
			log.Printf("Warning: failed to generate ZKP for review: %v", err)
		}
	}

	if err := n.DOIStore.SaveReview(&review); err != nil {
		return err
	}

	if err := n.DOIStore.UpdateReviewCount(review.DOI); err != nil {
		return err
	}

	if n.ZKPMan != nil && review.ZKPVerified {
		if err := n.tryAggregateAndAnnounce(review.DOI); err != nil {
			log.Printf("Warning: failed to aggregate ZKP for %s: %v", review.DOI, err)
		}
	}

	return nil
}

func (n *AcademiaNode) tryAggregateAndAnnounce(doi string) error {
	reviews, err := n.DOIStore.GetReviewsForDOI(doi)
	if err != nil {
		return err
	}

	var zkpReviews []*zkp.ReviewZKP
	for _, r := range reviews {
		if r.ZKPVerified && r.ZKPCommitment != "" {
			zkpReviews = append(zkpReviews, &zkp.ReviewZKP{
				ReviewID:      r.ReviewID,
				DOI:           r.DOI,
				CommitmentHex: r.ZKPCommitment,
				ProofHex:      r.ZKPProof,
				Threshold:     r.ZKPThreshold,
			})
		}
	}

	if len(zkpReviews) < 3 {
		log.Printf("Not enough verified reviews (%d) for aggregation of %s (need >= 3)", len(zkpReviews), doi)
		return nil
	}

	aggZKP, err := n.ZKPMan.AggregateReviews(doi, zkpReviews)
	if err != nil {
		return err
	}

	publicToken, err := n.ZKPMan.GeneratePublicVerificationToken(aggZKP)
	if err != nil {
		return err
	}

	announce := types.ZKPAggregateAnnounce{
		DOI:              doi,
		TotalReviews:     aggZKP.TotalReviews,
		PassingReviews:   aggZKP.PassingReviews,
		MinThreshold:     aggZKP.MinThreshold,
		AggregateProof:   aggZKP.AggregateProof,
		VerificationHash: aggZKP.VerificationHash,
		PublicToken:      publicToken,
		AnnouncedAt:      time.Now(),
		AnnouncerPeerID:  n.P2PNode.ID().String(),
	}

	record, err := n.DOIStore.GetDOIRecord(doi)
	if err == nil {
		record.ZKPVerifiedReviews = aggZKP.PassingReviews
		record.ZKPAggregateHash = aggZKP.VerificationHash
		record.ZKPVerificationURL = fmt.Sprintf("/api/v1/zkp/verify/%s", doi)
		record.IsVerifiedPublished = true
		n.DOIStore.SaveDOIRecord(record)
	}

	log.Printf("ZKP AGGREGATE for %s: %d/%d reviews passed (threshold %.0f)",
		doi, aggZKP.PassingReviews, aggZKP.TotalReviews, float64(aggZKP.MinThreshold))

	return n.P2PNode.Broadcast("zkp_aggregate", announce)
}

func (n *AcademiaNode) handleZKPAggregate(from peer.ID, payload []byte) error {
	var announce types.ZKPAggregateAnnounce
	if err := json.Unmarshal(payload, &announce); err != nil {
		return err
	}

	log.Printf("ZKP Aggregate announced for %s: %d/%d passed",
		announce.DOI, announce.PassingReviews, announce.TotalReviews)

	record, err := n.DOIStore.GetDOIRecord(announce.DOI)
	if err != nil {
		return err
	}

	if record.ZKPAggregateHash == "" || record.ZKPVerifiedReviews < announce.PassingReviews {
		record.ZKPVerifiedReviews = announce.PassingReviews
		record.ZKPAggregateHash = announce.VerificationHash
		record.ZKPVerificationURL = fmt.Sprintf("/api/v1/zkp/verify/%s", announce.DOI)
		record.IsVerifiedPublished = true
		return n.DOIStore.SaveDOIRecord(record)
	}

	return nil
}

func verifyZKPAggregate(c *cli.Context) error {
	doi := c.String("doi")
	dataDir := c.String("datadir")

	doiStore, err := storage.NewDOIStore(dataDir)
	if err != nil {
		return fmt.Errorf("failed to create DOI store: %w", err)
	}
	defer doiStore.Close()

	zkpMan, err := zkp.NewZKPManager(3)
	if err != nil {
		return fmt.Errorf("failed to create ZKP manager: %w", err)
	}

	reviews, err := doiStore.GetReviewsForDOI(doi)
	if err != nil {
		return fmt.Errorf("failed to get reviews for %s: %w", doi, err)
	}

	fmt.Printf("\n=== ZKP AGGREGATE VERIFICATION ===\n")
	fmt.Printf("DOI: %s\n", doi)
	fmt.Printf("Total reviews: %d\n", len(reviews))

	var zkpReviews []*zkp.ReviewZKP
	for _, r := range reviews {
		if r.ZKPCommitment != "" && r.ZKPProof != "" {
			zkpReview := &zkp.ReviewZKP{
				ReviewID:      r.ReviewID,
				DOI:           r.DOI,
				CommitmentHex: r.ZKPCommitment,
				ProofHex:      r.ZKPProof,
				Threshold:     r.ZKPThreshold,
			}

			verified := zkpMan.VerifyReviewZKP(zkpReview)
			status := "✓ VERIFIED"
			if !verified {
				status = "✗ UNVERIFIED"
			}
			fmt.Printf("  Review %s: %s (threshold %.0f)\n", r.ReviewID[:12], status, float64(r.ZKPThreshold))

			if verified {
				zkpReviews = append(zkpReviews, zkpReview)
			}
		}
	}

	fmt.Printf("\nVerified reviews with ZKP: %d\n", len(zkpReviews))

	if len(zkpReviews) >= 3 {
		aggZKP, err := zkpMan.AggregateReviews(doi, zkpReviews)
		if err != nil {
			return fmt.Errorf("failed to aggregate: %w", err)
		}

		result, err := zkpMan.VerifyAggregateZKP(aggZKP)
		if err != nil {
			return fmt.Errorf("verification error: %w", err)
		}

		fmt.Printf("\n=== AGGREGATE VERIFICATION RESULT ===\n")
		fmt.Printf("Valid: %v\n", result.Valid)
		fmt.Printf("Total Reviews: %d\n", result.TotalReviews)
		fmt.Printf("Passing Reviews: %d\n", result.PassingReviews)
		fmt.Printf("Minimum Threshold: %.0f/5\n", float64(result.MinThreshold))
		fmt.Printf("Message: %s\n", result.Message)
		fmt.Printf("Verification Hash: %s\n", aggZKP.VerificationHash)

		if result.Valid {
			publicToken, _ := zkpMan.GeneratePublicVerificationToken(aggZKP)
			fmt.Printf("\nPublic Verification Token:\n  %s\n", publicToken)
			fmt.Printf("\nDecryption NOT REQUIRED. Verification achieved via Zero-Knowledge Proofs.\n")
		}

		return nil
	}

	fmt.Printf("\nNeed at least 3 verified reviews for aggregate verification.\n")
	return nil
}

func generateKeys(c *cli.Context) error {
	outputDir := c.String("output")
	if err := os.MkdirAll(outputDir, 0700); err != nil {
		return fmt.Errorf("failed to create output directory: %w", err)
	}

	kp, err := crypto.GenerateKeyPair()
	if err != nil {
		return fmt.Errorf("failed to generate key pair: %w", err)
	}

	pubKeyHex := crypto.PublicKeyToHex(kp.PublicKey)

	privPath := filepath.Join(outputDir, "private.key")
	pubPath := filepath.Join(outputDir, "public.key")

	if err := os.WriteFile(privPath, []byte(hex.EncodeToString(kp.PrivateKey.D.Bytes())), 0600); err != nil {
		return fmt.Errorf("failed to write private key: %w", err)
	}

	if err := os.WriteFile(pubPath, []byte(pubKeyHex), 0644); err != nil {
		return fmt.Errorf("failed to write public key: %w", err)
	}

	fmt.Printf("Keys generated:\n  Private: %s\n  Public: %s\n", privPath, pubPath)
	return nil
}

func loadOrCreateKeys(dataDir string) (*crypto.KeyPair, error) {
	keyDir := filepath.Join(dataDir, "keys")

	privPath := filepath.Join(keyDir, "private.key")
	privData, err := os.ReadFile(privPath)
	if err == nil {
		dBytes, err := hex.DecodeString(strings.TrimSpace(string(privData)))
		if err == nil {
			kp, err := crypto.LoadPrivateKeyFromD(dBytes)
			if err == nil {
				log.Printf("Loaded existing keys from %s", keyDir)
				return kp, nil
			}
		}
		log.Printf("Warning: failed to load existing keys, generating new ones")
	}

	kp, err := crypto.GenerateKeyPair()
	if err != nil {
		return nil, err
	}

	if err := os.MkdirAll(keyDir, 0700); err != nil {
		return nil, err
	}

	pubKeyHex := crypto.PublicKeyToHex(kp.PublicKey)
	if err := os.WriteFile(filepath.Join(keyDir, "public.key"), []byte(pubKeyHex), 0644); err != nil {
		return nil, err
	}
	if err := os.WriteFile(privPath, []byte(hex.EncodeToString(kp.PrivateKey.D.Bytes())), 0600); err != nil {
		return nil, err
	}

	log.Printf("Generated new keys in %s", keyDir)
	return kp, nil
}
