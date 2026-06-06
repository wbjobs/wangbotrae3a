package network

import (
	"encoding/json"
	"github.com/gorilla/websocket"
	"sync"
	"time"
)

type Client struct {
	ID         string
	conn       *websocket.Conn
	send       chan []byte
	server     *Server
	mu         sync.Mutex
	lastAckTick uint64
	connected  bool
}

func NewClient(id string, conn *websocket.Conn, server *Server) *Client {
	return &Client{
		ID:        id,
		conn:      conn,
		send:      make(chan []byte, 256),
		server:    server,
		connected: true,
	}
}

func (c *Client) ReadPump() {
	defer func() {
		c.server.Disconnect(c.ID)
		c.conn.Close()
		close(c.send)
	}()

	c.conn.SetReadLimit(8192)
	c.conn.SetReadDeadline(time.Now().Add(60 * time.Second))
	c.conn.SetPongHandler(func(string) error {
		c.conn.SetReadDeadline(time.Now().Add(60 * time.Second))
		return nil
	})

	for {
		_, data, err := c.conn.ReadMessage()
		if err != nil {
			return
		}

		var msg Message
		err = json.Unmarshal(data, &msg)
		if err != nil {
			continue
		}

		c.server.HandleMessage(c, &msg)
	}
}

func (c *Client) WritePump() {
	ticker := time.NewTicker(54 * time.Second)
	defer func() {
		ticker.Stop()
		c.conn.Close()
	}()

	for {
		select {
		case message, ok := <-c.send:
			c.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if !ok {
				c.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}

			err := c.conn.WriteMessage(websocket.TextMessage, message)
			if err != nil {
				return
			}

		case <-ticker.C:
			c.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if err := c.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}

func (c *Client) Send(msg interface{}) {
	c.mu.Lock()
	defer c.mu.Unlock()

	if !c.connected {
		return
	}

	data, err := json.Marshal(msg)
	if err != nil {
		return
	}

	select {
	case c.send <- data:
	default:
	}
}

func (c *Client) Close() {
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.connected {
		c.connected = false
		c.conn.Close()
	}
}

func (c *Client) GetLastAckTick() uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.lastAckTick
}

func (c *Client) SetLastAckTick(tick uint64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.lastAckTick = tick
}
