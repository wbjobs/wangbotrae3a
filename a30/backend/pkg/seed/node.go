package seed

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"academia-p2p/pkg/ipfs"
	"academia-p2p/pkg/p2p"
	"academia-p2p/pkg/storage"
	"academia-p2p/pkg/types"
)

type SeedNode struct {
	P2PNode       *p2p.Node
	IPFSStore     *ipfs.IPFSStore
	DOIStore      *storage.DOIStore
	DataDir       string
	MaxPapers     int
	HotPapers     map[string]*types.HotPaper
	bandwidthLogs []types.BandwidthLog
	StartTime     time.Time
	mu            sync.RWMutex
	ctxCancel     func()
	running       bool
}

type seedStats struct {
	HotPapers map[string]*types.HotPaper `json:"hot_papers"`
}

func NewSeedNode(node *p2p.Node, ipfsStore *ipfs.IPFSStore, doiStore *storage.DOIStore, dataDir string, maxPapers int) (*SeedNode, error) {
	if maxPapers <= 0 {
		maxPapers = 100
	}

	sn := &SeedNode{
		P2PNode:   node,
		IPFSStore: ipfsStore,
		DOIStore:  doiStore,
		DataDir:   dataDir,
		MaxPapers: maxPapers,
		HotPapers: make(map[string]*types.HotPaper),
		StartTime: time.Now(),
	}

	if err := sn.loadState(); err != nil {
		log.Printf("Warning: failed to load seed state: %v", err)
	}

	return sn, nil
}

func (sn *SeedNode) Start() {
	sn.mu.Lock()
	if sn.running {
		sn.mu.Unlock()
		return
	}
	sn.running = true
	sn.mu.Unlock()

	ctx, cancel := context.WithCancel(context.Background())
	sn.ctxCancel = cancel

	go sn.paperDiscoveryLoop(ctx)
	go sn.popularityCalculationLoop(ctx)
	go sn.persistenceLoop(ctx)

	log.Printf("Seed node started - will seed up to %d hot papers", sn.MaxPapers)
}

func (sn *SeedNode) Stop() {
	sn.mu.Lock()
	if !sn.running {
		sn.mu.Unlock()
		return
	}
	sn.running = false
	sn.mu.Unlock()

	if sn.ctxCancel != nil {
		sn.ctxCancel()
	}

	if err := sn.saveState(); err != nil {
		log.Printf("Warning: failed to save seed state: %v", err)
	}

	log.Printf("Seed node stopped")
}

func (sn *SeedNode) paperDiscoveryLoop(ctx context.Context) {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()

	sn.discoverPapers()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			sn.discoverPapers()
		}
	}
}

func (sn *SeedNode) discoverPapers() {
	papers, err := sn.DOIStore.ListDOIs(sn.MaxPapers*2, 0)
	if err != nil {
		log.Printf("Seed: failed to list papers: %v", err)
		return
	}

	sn.mu.Lock()
	defer sn.mu.Unlock()

	for _, paper := range papers {
		if _, exists := sn.HotPapers[paper.DOI]; !exists {
			sn.HotPapers[paper.DOI] = &types.HotPaper{
				DOI:         paper.DOI,
				PDFCID:      paper.PDFCID,
				ReviewCount: paper.ReviewCount,
			}
		}
	}

	sn.evictColdPapers()
	sn.pinHotPapers()
}

func (sn *SeedNode) OnPaperAnnounced(record *types.DOIRecord) {
	sn.mu.Lock()
	defer sn.mu.Unlock()

	if _, exists := sn.HotPapers[record.DOI]; !exists {
		sn.HotPapers[record.DOI] = &types.HotPaper{
			DOI:         record.DOI,
			PDFCID:      record.PDFCID,
			ReviewCount: record.ReviewCount,
		}
		log.Printf("Seed: tracking new paper %s", record.DOI)
	}

	sn.evictColdPapers()
	sn.pinHotPapers()
}

func (sn *SeedNode) OnRequest(cid string, bytesServed int64, peerID string) {
	sn.mu.Lock()
	defer sn.mu.Unlock()

	var targetDOI string
	for doi, hp := range sn.HotPapers {
		if hp.PDFCID == cid {
			hp.RequestCount++
			hp.BytesServed += bytesServed
			hp.LastRequested = time.Now()
			targetDOI = doi
			break
		}
	}

	sn.bandwidthLogs = append(sn.bandwidthLogs, types.BandwidthLog{
		Timestamp:        time.Now(),
		CID:              cid,
		BytesTransferred: bytesServed,
		RequestType:      "pdf",
		RemotePeer:       peerID,
	})

	if len(sn.bandwidthLogs) > 10000 {
		sn.bandwidthLogs = sn.bandwidthLogs[5000:]
	}

	if targetDOI != "" {
		log.Printf("Seed: served %d bytes for %s to %s", bytesServed, targetDOI, peerID)
	}
}

func (sn *SeedNode) evictColdPapers() {
	type paperScore struct {
		doi   string
		score float64
	}

	var scores []paperScore
	for doi, hp := range sn.HotPapers {
		score := sn.calculatePopularityScore(hp)
		scores = append(scores, paperScore{doi, score})
		sn.HotPapers[doi].PopularityScore = score
	}

	sort.Slice(scores, func(i, j int) bool {
		return scores[i].score > scores[j].score
	})

	if len(scores) > sn.MaxPapers {
		for i := sn.MaxPapers; i < len(scores); i++ {
			doi := scores[i].doi
			if hp, ok := sn.HotPapers[doi]; ok && sn.IPFSStore != nil {
				if hp.PDFCID != "" {
					if err := sn.IPFSStore.Unpin(hp.PDFCID); err != nil {
						log.Printf("Seed: failed to unpin %s: %v", doi, err)
					}
				}
			}
			delete(sn.HotPapers, doi)
			log.Printf("Seed: evicted cold paper %s (score: %.2f)", doi, scores[i].score)
		}
	}
}

func (sn *SeedNode) calculatePopularityScore(hp *types.HotPaper) float64 {
	recencyFactor := 1.0
	if !hp.LastRequested.IsZero() {
		hoursSince := time.Since(hp.LastRequested).Hours()
		recencyFactor = 1.0 / (1.0 + hoursSince/24.0)
	}

	reviewFactor := 1.0 + float64(hp.ReviewCount)*0.2
	requestFactor := 1.0 + float64(hp.RequestCount)*0.1
	bandwidthFactor := 1.0 + float64(hp.BytesServed)/1024.0/1024.0*0.05

	return recencyFactor * reviewFactor * requestFactor * bandwidthFactor
}

func (sn *SeedNode) popularityCalculationLoop(ctx context.Context) {
	ticker := time.NewTicker(1 * time.Hour)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			sn.mu.Lock()
			for _, hp := range sn.HotPapers {
				hp.PopularityScore = sn.calculatePopularityScore(hp)
			}
			sn.evictColdPapers()
			sn.mu.Unlock()
			log.Printf("Seed: recalculated popularity for %d papers", len(sn.HotPapers))
		}
	}
}

func (sn *SeedNode) pinHotPapers() {
	if sn.IPFSStore == nil {
		return
	}

	pinnedCount := 0
	for doi, hp := range sn.HotPapers {
		if hp.PDFCID != "" {
			if err := sn.IPFSStore.PinAndTrack(hp.PDFCID, doi, "pdf-seed"); err != nil {
				log.Printf("Seed: failed to pin %s: %v", doi, err)
			} else {
				pinnedCount++
			}
		}
	}
	if pinnedCount > 0 {
		log.Printf("Seed: ensured pinning of %d hot papers", pinnedCount)
	}
}

func (sn *SeedNode) persistenceLoop(ctx context.Context) {
	ticker := time.NewTicker(10 * time.Minute)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if err := sn.saveState(); err != nil {
				log.Printf("Warning: failed to save seed state: %v", err)
			}
		}
	}
}

func (sn *SeedNode) loadState() error {
	statePath := filepath.Join(sn.DataDir, "seed_state.json")
	data, err := os.ReadFile(statePath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}

	var stats seedStats
	if err := json.Unmarshal(data, &stats); err != nil {
		return err
	}

	sn.mu.Lock()
	defer sn.mu.Unlock()

	for doi, hp := range stats.HotPapers {
		sn.HotPapers[doi] = hp
	}

	log.Printf("Loaded seed state: %d hot papers tracked", len(sn.HotPapers))
	return nil
}

func (sn *SeedNode) saveState() error {
	sn.mu.RLock()
	defer sn.mu.RUnlock()

	stats := seedStats{
		HotPapers: sn.HotPapers,
	}

	data, err := json.MarshalIndent(stats, "", "  ")
	if err != nil {
		return err
	}

	statePath := filepath.Join(sn.DataDir, "seed_state.json")
	tmpPath := statePath + ".tmp"
	if err := os.WriteFile(tmpPath, data, 0644); err != nil {
		return err
	}

	return os.Rename(tmpPath, statePath)
}

func (sn *SeedNode) GetStats() types.SeedNodeStats {
	sn.mu.RLock()
	defer sn.mu.RUnlock()

	totalBytes := int64(0)
	totalRequests := int64(0)
	for _, bl := range sn.bandwidthLogs {
		totalBytes += bl.BytesTransferred
		totalRequests++
	}

	var hotPapers []types.HotPaper
	for _, hp := range sn.HotPapers {
		hotPapers = append(hotPapers, *hp)
	}

	sort.Slice(hotPapers, func(i, j int) bool {
		return hotPapers[i].PopularityScore > hotPapers[j].PopularityScore
	})

	if len(hotPapers) > 10 {
		hotPapers = hotPapers[:10]
	}

	uptime := time.Since(sn.StartTime).Hours()
	contributionScore := float64(totalBytes)/1024.0/1024.0 + float64(totalRequests)*0.01 + float64(len(sn.HotPapers))*0.1
	if uptime > 0 {
		contributionScore *= (1.0 + uptime/100.0)
	}

	return types.SeedNodeStats{
		NodeID:            sn.P2PNode.ID().String(),
		StartTime:         sn.StartTime,
		TotalPinnedPapers: len(sn.HotPapers),
		TotalBandwidthMB:  totalBytes / 1024 / 1024,
		TotalRequests:     totalRequests,
		HotPapers:         hotPapers,
		IsSeed:            true,
		ContributionScore: contributionScore,
	}
}

func (sn *SeedNode) GetHotPaperCount() int {
	sn.mu.RLock()
	defer sn.mu.RUnlock()
	return len(sn.HotPapers)
}

func (sn *SeedNode) GetBandwidthLogs(limit int) []types.BandwidthLog {
	sn.mu.RLock()
	defer sn.mu.RUnlock()

	if limit <= 0 || limit > len(sn.bandwidthLogs) {
		limit = len(sn.bandwidthLogs)
	}

	logs := make([]types.BandwidthLog, limit)
	copy(logs, sn.bandwidthLogs[len(sn.bandwidthLogs)-limit:])
	return logs
}
