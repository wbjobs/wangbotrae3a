package ipfs

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	shell "github.com/ipfs/go-ipfs-api"

	"academia-p2p/pkg/types"
)

type PinRecord struct {
	CID        string    `json:"cid"`
	DOI        string    `json:"doi"`
	Type       string    `json:"type"`
	PinnedAt   time.Time `json:"pinned_at"`
	Replicated bool      `json:"replicated"`
}

type IPFSStore struct {
	Shell      *shell.Shell
	pinTracker *PinTracker
	mu         sync.RWMutex
}

type PinTracker struct {
	filePath string
	records  map[string]*PinRecord
	mu       sync.RWMutex
}

func NewPinTracker(dataDir string) (*PinTracker, error) {
	pt := &PinTracker{
		filePath: filepath.Join(dataDir, "pins.json"),
		records:  make(map[string]*PinRecord),
	}

	if err := pt.load(); err != nil {
		log.Printf("Pin tracker: starting fresh (%v)", err)
	}

	return pt, nil
}

func (pt *PinTracker) load() error {
	data, err := os.ReadFile(pt.filePath)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}

	var records []*PinRecord
	if err := json.Unmarshal(data, &records); err != nil {
		return err
	}

	for _, r := range records {
		pt.records[r.CID] = r
	}
	return nil
}

func (pt *PinTracker) save() error {
	var records []*PinRecord
	for _, r := range pt.records {
		records = append(records, r)
	}

	data, err := json.MarshalIndent(records, "", "  ")
	if err != nil {
		return err
	}

	tmpPath := pt.filePath + ".tmp"
	if err := os.WriteFile(tmpPath, data, 0644); err != nil {
		return err
	}

	return os.Rename(tmpPath, pt.filePath)
}

func (pt *PinTracker) Record(cid, doi, pinType string) error {
	pt.mu.Lock()
	defer pt.mu.Unlock()

	pt.records[cid] = &PinRecord{
		CID:        cid,
		DOI:        doi,
		Type:       pinType,
		PinnedAt:   time.Now(),
		Replicated: false,
	}

	return pt.save()
}

func (pt *PinTracker) MarkReplicated(cid string) error {
	pt.mu.Lock()
	defer pt.mu.Unlock()

	if r, ok := pt.records[cid]; ok {
		r.Replicated = true
		return pt.save()
	}
	return nil
}

func (pt *PinTracker) GetAllPins() []*PinRecord {
	pt.mu.RLock()
	defer pt.mu.RUnlock()

	var result []*PinRecord
	for _, r := range pt.records {
		result = append(result, r)
	}
	return result
}

func (pt *PinTracker) GetUnreplicated() []*PinRecord {
	pt.mu.RLock()
	defer pt.mu.RUnlock()

	var result []*PinRecord
	for _, r := range pt.records {
		if !r.Replicated {
			result = append(result, r)
		}
	}
	return result
}

func NewIPFSStore(apiAddr string, dataDir string) (*IPFSStore, error) {
	sh := shell.NewShell(apiAddr)
	if sh == nil {
		return nil, fmt.Errorf("failed to create IPFS shell")
	}

	pt, err := NewPinTracker(dataDir)
	if err != nil {
		return nil, fmt.Errorf("failed to create pin tracker: %w", err)
	}

	store := &IPFSStore{
		Shell:      sh,
		pinTracker: pt,
	}

	go store.repinOnStartup()

	return store, nil
}

func (s *IPFSStore) repinOnStartup() {
	time.Sleep(3 * time.Second)

	pins := s.pinTracker.GetAllPins()
	if len(pins) == 0 {
		return
	}

	log.Printf("Re-pin check: %d tracked CIDs", len(pins))

	for _, pin := range pins {
		isPinned, err := s.Shell.IsPinned(pin.CID)
		if err != nil {
			log.Printf("Re-pinning CID %s (check failed: %v)", pin.CID[:16], err)
			if err := s.Shell.Pin(pin.CID); err != nil {
				log.Printf("Failed to re-pin %s: %v", pin.CID[:16], err)
			} else {
				log.Printf("Successfully re-pinned %s", pin.CID[:16])
			}
			continue
		}

		if !isPinned {
			log.Printf("Re-pinning CID %s (was unpinned)", pin.CID[:16])
			if err := s.Shell.Pin(pin.CID); err != nil {
				log.Printf("Failed to re-pin %s: %v", pin.CID[:16], err)
			}
		}
	}

	log.Printf("Re-pin check complete")
}

func (s *IPFSStore) AddFile(filePath string) (string, error) {
	file, err := os.Open(filePath)
	if err != nil {
		return "", fmt.Errorf("failed to open file: %w", err)
	}
	defer file.Close()

	cid, err := s.Shell.Add(file)
	if err != nil {
		return "", fmt.Errorf("failed to add file to IPFS: %w", err)
	}

	if err := s.Shell.Pin(cid); err != nil {
		log.Printf("Warning: failed to pin CID %s: %v", cid, err)
	}

	return cid, nil
}

func (s *IPFSStore) AddFileWithDOI(filePath string, doi string) (string, error) {
	cid, err := s.AddFile(filePath)
	if err != nil {
		return "", err
	}

	if err := s.pinTracker.Record(cid, doi, "pdf"); err != nil {
		log.Printf("Warning: failed to record pin for %s: %v", cid[:16], err)
	}

	return cid, nil
}

func (s *IPFSStore) AddBytes(data []byte) (string, error) {
	reader := bytes.NewReader(data)
	cid, err := s.Shell.Add(reader)
	if err != nil {
		return "", fmt.Errorf("failed to add bytes to IPFS: %w", err)
	}

	if err := s.Shell.Pin(cid); err != nil {
		log.Printf("Warning: failed to pin CID %s: %v", cid, err)
	}

	return cid, nil
}

func (s *IPFSStore) AddJSON(obj interface{}) (string, error) {
	jsonData, err := json.Marshal(obj)
	if err != nil {
		return "", fmt.Errorf("failed to marshal JSON: %w", err)
	}
	return s.AddBytes(jsonData)
}

func (s *IPFSStore) AddJSONWithDOI(obj interface{}, doi string) (string, error) {
	cid, err := s.AddJSON(obj)
	if err != nil {
		return "", err
	}

	if err := s.pinTracker.Record(cid, doi, "metadata"); err != nil {
		log.Printf("Warning: failed to record pin for %s: %v", cid[:16], err)
	}

	return cid, nil
}

func (s *IPFSStore) PinAndTrack(cid string, doi string, pinType string) error {
	if err := s.Shell.Pin(cid); err != nil {
		return fmt.Errorf("failed to pin %s: %w", cid, err)
	}

	if err := s.pinTracker.Record(cid, doi, pinType); err != nil {
		log.Printf("Warning: failed to record pin for %s: %v", cid[:16], err)
	}

	log.Printf("Pinned %s (%s) for DOI %s", pinType, cid[:16], doi)
	return nil
}

func (s *IPFSStore) ReplicatePaper(record *types.DOIRecord) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if record.PDFCID != "" {
		if err := s.PinAndTrack(record.PDFCID, record.DOI, "pdf"); err != nil {
			log.Printf("Failed to replicate PDF %s: %v", record.PDFCID[:16], err)
		}
	}

	if record.MetadataCID != "" {
		if err := s.PinAndTrack(record.MetadataCID, record.DOI, "metadata"); err != nil {
			log.Printf("Failed to replicate metadata %s: %v", record.MetadataCID[:16], err)
		}
	}

	return nil
}

func (s *IPFSStore) GetBytes(cid string) ([]byte, error) {
	reader, err := s.Shell.Cat(cid)
	if err != nil {
		return nil, fmt.Errorf("failed to cat IPFS content: %w", err)
	}
	defer reader.Close()

	data, err := io.ReadAll(reader)
	if err != nil {
		return nil, fmt.Errorf("failed to read IPFS content: %w", err)
	}
	return data, nil
}

func (s *IPFSStore) GetJSON(cid string, obj interface{}) error {
	data, err := s.GetBytes(cid)
	if err != nil {
		return err
	}
	return json.Unmarshal(data, obj)
}

func (s *IPFSStore) Pin(cid string) error {
	return s.Shell.Pin(cid)
}

func (s *IPFSStore) Unpin(cid string) error {
	return s.Shell.Unpin(cid)
}

func (s *IPFSStore) IsPinned(cid string) (bool, error) {
	return s.Shell.IsPinned(cid)
}

func (s *IPFSStore) IsConnected() bool {
	_, err := s.Shell.ID()
	return err == nil
}

func (s *IPFSStore) GetPinTracker() *PinTracker {
	return s.pinTracker
}
