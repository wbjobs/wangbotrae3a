package api

import (
	"encoding/json"
	"iot-gateway/internal/scheduler"
	"iot-gateway/pkg/types"
	"log"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
)

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

type WebSocketManager struct {
	scheduler   *scheduler.Scheduler
	clients     sync.Map
	clientCount int64
	broadcast   chan *types.WSMessage
	stopChan    chan struct{}
	running     bool
}

func NewWebSocketManager(sched *scheduler.Scheduler) *WebSocketManager {
	return &WebSocketManager{
		scheduler: sched,
		broadcast: make(chan *types.WSMessage, 1000),
		stopChan:  make(chan struct{}),
	}
}

func (m *WebSocketManager) Start() {
	m.running = true
	go m.broadcastLoop()
	go m.dataListener()
}

func (m *WebSocketManager) Stop() {
	if !m.running {
		return
	}
	m.running = false
	close(m.stopChan)

	m.clients.Range(func(key, _ interface{}) bool {
		if conn, ok := key.(*websocket.Conn); ok {
			conn.Close()
		}
		m.clients.Delete(key)
		return true
	})
}

func (m *WebSocketManager) broadcastLoop() {
	for {
		select {
		case <-m.stopChan:
			return
		case msg := <-m.broadcast:
			var toRemove []*websocket.Conn
			m.clients.Range(func(key, _ interface{}) bool {
				conn := key.(*websocket.Conn)
				if err := m.sendMessage(conn, msg); err != nil {
					toRemove = append(toRemove, conn)
				}
				return true
			})
			for _, conn := range toRemove {
				m.removeClient(conn)
			}
		}
	}
}

func (m *WebSocketManager) dataListener() {
	dataChan := m.scheduler.WSDataChan()

	for {
		select {
		case <-m.stopChan:
			return
		case point := <-dataChan:
			rawValues := bytesToUint16Array(point.RawValue)

			payload := map[string]interface{}{
				"id":         point.ID,
				"deviceId":   point.DeviceID,
				"registerId": point.RegisterID,
				"timestamp":  point.Timestamp.UnixMilli(),
				"value":      point.Value,
				"rawValue":   rawValues,
			}

			msg := &types.WSMessage{
				Type:    "data",
				Payload: payload,
			}

			select {
			case m.broadcast <- msg:
			default:
			}
		}
	}
}

func (m *WebSocketManager) sendMessage(conn *websocket.Conn, msg *types.WSMessage) error {
	conn.SetWriteDeadline(time.Now().Add(5 * time.Second))

	data, err := json.Marshal(msg)
	if err != nil {
		log.Printf("Failed to marshal WebSocket message: %v", err)
		return err
	}

	if err := conn.WriteMessage(websocket.TextMessage, data); err != nil {
		return err
	}
	return nil
}

func (m *WebSocketManager) addClient(conn *websocket.Conn) {
	m.clients.Store(conn, true)
	atomic.AddInt64(&m.clientCount, 1)
	log.Printf("WebSocket client connected, total: %d", atomic.LoadInt64(&m.clientCount))
}

func (m *WebSocketManager) removeClient(conn *websocket.Conn) {
	if _, exists := m.clients.LoadAndDelete(conn); exists {
		atomic.AddInt64(&m.clientCount, -1)
		conn.Close()
		log.Printf("WebSocket client disconnected, total: %d", atomic.LoadInt64(&m.clientCount))
	}
}

func (h *Handler) HandleWebSocket(c *gin.Context) {
	conn, err := upgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		log.Printf("Failed to upgrade WebSocket: %v", err)
		return
	}

	h.wsManager.addClient(conn)
	defer h.wsManager.removeClient(conn)

	for {
		conn.SetReadDeadline(time.Now().Add(60 * time.Second))
		_, msg, err := conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseAbnormalClosure) {
				log.Printf("WebSocket read error: %v", err)
			}
			break
		}

		var wsMsg types.WSMessage
		if err := json.Unmarshal(msg, &wsMsg); err != nil {
			continue
		}

		if wsMsg.Type == "ping" {
			response := &types.WSMessage{
				Type:    "pong",
				Payload: time.Now().UnixMilli(),
			}
			data, _ := json.Marshal(response)
			conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
			conn.WriteMessage(websocket.TextMessage, data)
		}
	}
}

func bytesToUint16Array(data []byte) []uint16 {
	if data == nil {
		return nil
	}
	result := make([]uint16, len(data)/2)
	for i := range result {
		result[i] = uint16(data[i*2])<<8 | uint16(data[i*2+1])
	}
	return result
}
