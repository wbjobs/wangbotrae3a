package network

import (
	"encoding/json"
	"github.com/blockgame/server/internal/game"
	"github.com/blockgame/server/internal/snapshot"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"log"
	"net/http"
	"sync"
	"time"
)

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

type Server struct {
	gameInstance *game.Game
	clients      map[string]*Client
	mu           sync.RWMutex
	broadcastTicker *time.Ticker
}

func NewServer(g *game.Game) *Server {
	return &Server{
		gameInstance: g,
		clients:      make(map[string]*Client),
	}
}

func (s *Server) HandleWebSocket(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("WebSocket upgrade error: %v", err)
		return
	}

	playerID := uuid.New().String()
	client := NewClient(playerID, conn, s)

	s.AddClient(client)

	log.Printf("Client connected: %s", playerID)

	go client.WritePump()
	client.ReadPump()
}

func (s *Server) AddClient(client *Client) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.clients[client.ID] = client
}

func (s *Server) Disconnect(playerID string) {
	s.mu.Lock()
	client, exists := s.clients[playerID]
	if exists {
		delete(s.clients, playerID)
		client.Close()
	}
	s.mu.Unlock()

	if exists {
		s.gameInstance.RemovePlayer(playerID)
		s.broadcastPlayerLeave(playerID)
		log.Printf("Client disconnected: %s", playerID)
	}
}

func (s *Server) HandleMessage(client *Client, msg *Message) {
	switch msg.Type {
	case MsgTypeHello:
		s.handleHello(client)
	case MsgTypeInput:
		s.handleInput(client, msg)
	case MsgTypeAck:
		s.handleAck(client, msg)
	case MsgTypePing:
		s.handlePing(client, msg)
	case MsgTypeConfigUpdate:
		s.handleConfigUpdate(client, msg)
	case MsgTypeLevelUpdate:
		s.handleLevelUpdate(client, msg)
	}
}

func (s *Server) handleHello(client *Client) {
	bodyID, ok := s.gameInstance.AddPlayer(client.ID)
	if !ok {
		return
	}

	levelConfig := s.gameInstance.Level

	welcome := WelcomeMessage{
		PlayerID: client.ID,
		BodyID:   bodyID,
	}
	welcome.Level.Width = levelConfig.Width
	welcome.Level.Height = levelConfig.Height

	client.Send(Message{
		Type: MsgTypeWelcome,
		Data: welcome,
	})

	s.broadcastPlayerJoin(client.ID)
}

func (s *Server) handleInput(client *Client, msg *Message) {
	dataBytes, err := json.Marshal(msg.Data)
	if err != nil {
		return
	}

	var input InputMessage
	err = json.Unmarshal(dataBytes, &input)
	if err != nil {
		return
	}

	gameInput := game.PlayerInput{
		PlayerID:  input.PlayerID,
		Tick:      input.Tick,
		MoveX:     input.MoveX,
		MoveY:     input.MoveY,
		Jump:      input.Jump,
		Timestamp: input.Timestamp,
	}

	s.gameInstance.AddInput(gameInput)
}

func (s *Server) handleAck(client *Client, msg *Message) {
	dataBytes, err := json.Marshal(msg.Data)
	if err != nil {
		return
	}

	var ack AckMessage
	err = json.Unmarshal(dataBytes, &ack)
	if err != nil {
		return
	}

	client.SetLastAckTick(ack.Tick)
}

func (s *Server) handlePing(client *Client, msg *Message) {
	dataBytes, err := json.Marshal(msg.Data)
	if err != nil {
		return
	}

	var ping PingMessage
	err = json.Unmarshal(dataBytes, &ping)
	if err != nil {
		return
	}

	now := float64(time.Now().UnixNano()) / 1e9
	pong := PongMessage{
		ClientTime: ping.ClientTime,
		ServerTime: now,
	}

	client.Send(Message{
		Type: MsgTypePong,
		Data: pong,
	})
}

func (s *Server) handleConfigUpdate(client *Client, msg *Message) {
	dataBytes, err := json.Marshal(msg.Data)
	if err != nil {
		return
	}

	var config ConfigUpdateMessage
	err = json.Unmarshal(dataBytes, &config)
	if err != nil {
		return
	}

	s.gameInstance.UpdateConfig(config.Gravity, config.Width, config.Height)
	s.broadcastConfigUpdate(config)
}

func (s *Server) handleLevelUpdate(client *Client, msg *Message) {
	dataBytes, err := json.Marshal(msg.Data)
	if err != nil {
		return
	}

	var config ConfigUpdateMessage
	err = json.Unmarshal(dataBytes, &config)
	if err != nil {
		return
	}

	if config.LevelID != "" {
		levelPath := "config/" + config.LevelID + ".json"
		levelConfig, err := game.LoadLevelConfig(levelPath)
		if err == nil {
			s.gameInstance.ReloadLevelConfig(levelConfig)
			s.broadcastLevelUpdate(levelConfig)
		} else {
			log.Printf("Failed to load level %s: %v", config.LevelID, err)
		}
	}
}

func (s *Server) broadcastConfigUpdate(config ConfigUpdateMessage) {
	msg := Message{
		Type: MsgTypeConfigUpdate,
		Data: config,
	}

	s.mu.RLock()
	defer s.mu.RUnlock()

	for _, c := range s.clients {
		c.Send(msg)
	}
}

func (s *Server) broadcastLevelUpdate(config *game.LevelConfig) {
	msg := Message{
		Type: MsgTypeLevelUpdate,
		Data: ConfigUpdateMessage{
			Gravity: config.Gravity,
			Width:   config.Width,
			Height:  config.Height,
			LevelID: config.Name,
		},
	}

	s.mu.RLock()
	defer s.mu.RUnlock()

	for _, c := range s.clients {
		c.Send(msg)
	}
}

func (s *Server) broadcastPlayerJoin(playerID string) {
	msg := Message{
		Type: MsgTypePlayerJoin,
		Data: PlayerJoinMessage{
			PlayerID: playerID,
		},
	}

	s.mu.RLock()
	defer s.mu.RUnlock()

	for _, c := range s.clients {
		if c.ID != playerID {
			c.Send(msg)
		}
	}
}

func (s *Server) broadcastPlayerLeave(playerID string) {
	msg := Message{
		Type: MsgTypePlayerLeave,
		Data: PlayerLeaveMessage{
			PlayerID: playerID,
		},
	}

	s.mu.RLock()
	defer s.mu.RUnlock()

	for _, c := range s.clients {
		c.Send(msg)
	}
}

func (s *Server) BroadcastSnapshots() {
	s.mu.RLock()
	clients := make([]*Client, 0, len(s.clients))
	for _, c := range s.clients {
		clients = append(clients, c)
	}
	s.mu.RUnlock()

	for _, client := range clients {
		lastTick := client.GetLastAckTick()
		
		playerX, playerY, ok := s.gameInstance.GetPlayerPosition(client.ID)
		
		var delta *snapshot.DeltaSnapshot
		if ok {
			delta = s.gameInstance.GetDeltaSnapshotAOI(client.ID, lastTick, playerX, playerY)
		} else {
			delta = s.gameInstance.GetDeltaSnapshot(client.ID, lastTick)
		}

		if delta == nil {
			continue
		}

		snapshotMsg := convertToSnapshotMessage(delta)
		msg := Message{
			Type: MsgTypeSnapshot,
			Data: snapshotMsg,
		}

		client.Send(msg)
	}
}

func convertToSnapshotMessage(delta *snapshot.DeltaSnapshot) SnapshotMessage {
	return SnapshotMessage{
		Tick:     delta.Tick,
		BaseTick: delta.BaseTick,
		Time:     delta.Time,
		Entities: delta.Updated,
		Removed:  delta.Removed,
		IsFull:   delta.IsFull,
	}
}

func (s *Server) Start() {
	s.broadcastTicker = time.NewTicker(time.Second / 30)

	go func() {
		for range s.broadcastTicker.C {
			s.BroadcastSnapshots()
		}
	}()
}

func (s *Server) Stop() {
	if s.broadcastTicker != nil {
		s.broadcastTicker.Stop()
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	for _, client := range s.clients {
		client.Close()
	}
	s.clients = make(map[string]*Client)
}
