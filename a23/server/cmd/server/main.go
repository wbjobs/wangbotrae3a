package main

import (
	"encoding/json"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/blockgame/server/internal/game"
	"github.com/blockgame/server/internal/network"
)

type ConfigUpdateRequest struct {
	Gravity float64 `json:"gravity"`
	Width   float64 `json:"width"`
	Height  float64 `json:"height"`
	LevelID string  `json:"levelId"`
}

func main() {
	addr := flag.String("addr", ":8080", "HTTP server address")
	levelFile := flag.String("level", "config/level.json", "Level configuration file")
	flag.Parse()

	absLevelPath, err := filepath.Abs(*levelFile)
	if err != nil {
		log.Printf("Warning: could not resolve level path: %v", err)
		absLevelPath = *levelFile
	}

	levelConfig, err := game.LoadLevelConfig(absLevelPath)
	if err != nil {
		log.Fatalf("Failed to load level config: %v", err)
	}
	log.Printf("Loaded level: %s (%.0f x %.0f)", levelConfig.Name, levelConfig.Width, levelConfig.Height)

	gameInstance := game.NewGame(levelConfig)
	gameInstance.Start()
	log.Println("Game engine started (60Hz fixed tick)")

	server := network.NewServer(gameInstance)
	server.Start()
	log.Println("Network server started (30Hz snapshot broadcast)")

	http.HandleFunc("/ws", server.HandleWebSocket)

	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain")
		w.Write([]byte("Block Game Server\nWebSocket endpoint: /ws\nAPI: /api/config, /api/level\n"))
	})

	http.HandleFunc("/api/config", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")

		if r.Method == "OPTIONS" {
			return
		}

		if r.Method == "GET" {
			currentConfig := map[string]interface{}{
				"gravity": gameInstance.Level.Gravity,
				"width":   gameInstance.Level.Width,
				"height":  gameInstance.Level.Height,
				"name":    gameInstance.Level.Name,
			}
			json.NewEncoder(w).Encode(map[string]interface{}{
				"success": true,
				"data":    currentConfig,
			})
			return
		}

		if r.Method == "POST" {
			var req ConfigUpdateRequest
			if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}

			gameInstance.UpdateConfig(req.Gravity, req.Width, req.Height)
			log.Printf("Config updated via HTTP API: gravity=%.0f", req.Gravity)

			json.NewEncoder(w).Encode(map[string]interface{}{
				"success": true,
				"message": "Config updated",
			})
			return
		}

		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
	})

	http.HandleFunc("/api/level/reload", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")

		if r.Method == "OPTIONS" {
			return
		}

		if r.Method != "POST" {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}

		var req struct {
			LevelID string `json:"levelId"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}

		levelPath := "config/" + req.LevelID + ".json"
		if req.LevelID == "" {
			levelPath = absLevelPath
		}

		newConfig, err := game.LoadLevelConfig(levelPath)
		if err != nil {
			http.Error(w, "Failed to load level: "+err.Error(), http.StatusBadRequest)
			return
		}

		gameInstance.ReloadLevelConfig(newConfig)

		json.NewEncoder(w).Encode(map[string]interface{}{
			"success": true,
			"message": "Level reloaded",
			"data": map[string]interface{}{
				"name":    newConfig.Name,
				"gravity": newConfig.Gravity,
				"width":   newConfig.Width,
				"height":  newConfig.Height,
			},
		})
	})

	go startFileWatcher(absLevelPath, gameInstance)

	sigChan := make(chan os.Signal, 1)
	signal.Notify(sigChan, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		log.Printf("HTTP server listening on %s", *addr)
		if err := http.ListenAndServe(*addr, nil); err != nil {
			log.Printf("HTTP server error: %v", err)
			sigChan <- syscall.SIGTERM
		}
	}()

	<-sigChan
	log.Println("Shutting down...")

	server.Stop()
	gameInstance.Stop()

	log.Println("Server stopped gracefully")
}

func startFileWatcher(filePath string, gameInstance *game.Game) {
	var lastModTime time.Time
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()

	for range ticker.C {
		info, err := os.Stat(filePath)
		if err != nil {
			continue
		}

		if !lastModTime.IsZero() && info.ModTime().After(lastModTime) {
			log.Println("Detected level file change, reloading...")
			newConfig, err := game.LoadLevelConfig(filePath)
			if err == nil {
				gameInstance.ReloadLevelConfig(newConfig)
			} else {
				log.Printf("Failed to reload level: %v", err)
			}
		}
		lastModTime = info.ModTime()
	}
}
