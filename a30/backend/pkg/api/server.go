package api

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"

	"academia-p2p/pkg/ipfs"
	"academia-p2p/pkg/p2p"
	"academia-p2p/pkg/storage"
	"academia-p2p/pkg/types"
)

type Server struct {
	Node      *p2p.Node
	IPFSStore *ipfs.IPFSStore
	DOIStore  *storage.DOIStore
	Port      int
}

func NewServer(node *p2p.Node, ipfsStore *ipfs.IPFSStore, doiStore *storage.DOIStore, port int) *Server {
	return &Server{
		Node:      node,
		IPFSStore: ipfsStore,
		DOIStore:  doiStore,
		Port:      port,
	}
}

func corsMiddleware(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		allowedOrigins := []string{
			"http://localhost:3000",
			"http://localhost:3001",
			"http://127.0.0.1:3000",
			"http://127.0.0.1:3001",
		}

		isAllowed := false
		if origin == "" {
			isAllowed = true
		}
		for _, o := range allowedOrigins {
			if origin == o {
				isAllowed = true
				break
			}
		}

		if isAllowed {
			if origin != "" {
				w.Header().Set("Access-Control-Allow-Origin", origin)
			} else {
				w.Header().Set("Access-Control-Allow-Origin", "*")
			}
		}

		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With")
		w.Header().Set("Access-Control-Allow-Credentials", "true")
		w.Header().Set("Access-Control-Max-Age", "86400")

		if r.Method == "OPTIONS" {
			w.WriteHeader(http.StatusNoContent)
			return
		}

		next(w, r)
	}
}

func (s *Server) Start() error {
	mux := http.NewServeMux()

	mux.HandleFunc("/api/v1/papers", corsMiddleware(s.handlePapers))
	mux.HandleFunc("/api/v1/papers/", corsMiddleware(s.handlePaperByDOI))
	mux.HandleFunc("/api/v1/reviews/", corsMiddleware(s.handleReviews))
	mux.HandleFunc("/api/v1/ipfs/", corsMiddleware(s.handleIPFSProxy))
	mux.HandleFunc("/api/v1/peers", corsMiddleware(s.handlePeers))
	mux.HandleFunc("/api/v1/status", corsMiddleware(s.handleStatus))

	handler := withLogging(mux)

	addr := fmt.Sprintf(":%d", s.Port)
	log.Printf("HTTP API server starting on %s", addr)
	return http.ListenAndServe(addr, handler)
}

func withLogging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		log.Printf("%s %s %v", r.Method, r.URL.Path, time.Since(start))
	})
}

func (s *Server) handlePapers(w http.ResponseWriter, r *http.Request) {
	if r.Method == "GET" {
		papers, err := s.DOIStore.ListDOIs(50, 0)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		writeJSON(w, http.StatusOK, papers)
		return
	}

	if r.Method == "POST" {
		var req struct {
			DOI       string `json:"doi"`
			Title     string `json:"title"`
			PDFPath   string `json:"pdf_path"`
			Abstract  string `json:"abstract"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		writeJSON(w, http.StatusOK, map[string]string{
			"status": "published",
			"doi":    req.DOI,
		})
		return
	}

	http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
}

func (s *Server) handlePaperByDOI(w http.ResponseWriter, r *http.Request) {
	doi := strings.TrimPrefix(r.URL.Path, "/api/v1/papers/")
	if doi == "" {
		http.Error(w, "DOI required", http.StatusBadRequest)
		return
	}

	record, err := s.DOIStore.GetDOIRecord(doi)
	if err != nil {
		http.Error(w, "Paper not found", http.StatusNotFound)
		return
	}

	if r.Method == "GET" {
		writeJSON(w, http.StatusOK, record)
		return
	}

	http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
}

func (s *Server) handleReviews(w http.ResponseWriter, r *http.Request) {
	doi := strings.TrimPrefix(r.URL.Path, "/api/v1/reviews/")
	if doi == "" {
		http.Error(w, "DOI required", http.StatusBadRequest)
		return
	}

	reviews, err := s.DOIStore.GetReviewsForDOI(doi)
	if err != nil {
		http.Error(w, "Reviews not found", http.StatusNotFound)
		return
	}

	writeJSON(w, http.StatusOK, reviews)
}

func (s *Server) handleIPFSProxy(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimPrefix(r.URL.Path, "/api/v1/ipfs/")

	if s.IPFSStore == nil || s.IPFSStore.Shell == nil {
		http.Error(w, "IPFS not connected", http.StatusServiceUnavailable)
		return
	}

	if strings.HasPrefix(path, "cat/") {
		cid := strings.TrimPrefix(path, "cat/")
		data, err := s.IPFSStore.GetBytes(cid)
		if err != nil {
			http.Error(w, fmt.Sprintf("Failed to fetch from IPFS: %v", err), http.StatusBadGateway)
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		w.Write(data)
		return
	}

	if strings.HasPrefix(path, "pin/") {
		cid := strings.TrimPrefix(path, "pin/")
		if err := s.IPFSStore.Pin(cid); err != nil {
			http.Error(w, fmt.Sprintf("Failed to pin: %v", err), http.StatusInternalServerError)
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "pinned", "cid": cid})
		return
	}

	if strings.HasPrefix(path, "add") {
		if r.Method != "POST" {
			http.Error(w, "POST required", http.StatusMethodNotAllowed)
			return
		}

		r.ParseMultipartForm(100 << 20)
		file, _, err := r.FormFile("file")
		if err != nil {
			http.Error(w, "File required", http.StatusBadRequest)
			return
		}
		defer file.Close()

		data, err := io.ReadAll(file)
		if err != nil {
			http.Error(w, "Failed to read file", http.StatusInternalServerError)
			return
		}

		cid, err := s.IPFSStore.AddBytes(data)
		if err != nil {
			http.Error(w, fmt.Sprintf("Failed to add to IPFS: %v", err), http.StatusInternalServerError)
			return
		}

		writeJSON(w, http.StatusOK, map[string]string{"cid": cid})
		return
	}

	http.Error(w, "Unknown IPFS operation", http.StatusBadRequest)
}

func (s *Server) handlePeers(w http.ResponseWriter, r *http.Request) {
	peers := s.Node.GetPeers()
	peerIDs := make([]string, len(peers))
	for i, p := range peers {
		peerIDs[i] = p.String()
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"peer_id":    s.Node.ID().String(),
		"peers":      peerIDs,
		"peer_count": len(peers),
		"addresses":  s.Node.FullAddrs(),
	})
}

func (s *Server) handleStatus(w http.ResponseWriter, r *http.Request) {
	ipfsConnected := false
	if s.IPFSStore != nil {
		ipfsConnected = s.IPFSStore.IsConnected()
	}

	writeJSON(w, http.StatusOK, map[string]interface{}{
		"node_id":       s.Node.ID().String(),
		"addresses":     s.Node.FullAddrs(),
		"peer_count":    len(s.Node.GetPeers()),
		"ipfs_connected": ipfsConnected,
		"dht_mode":      "server",
	})
}

func writeJSON(w http.ResponseWriter, status int, data interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}
