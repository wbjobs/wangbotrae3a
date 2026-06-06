package modbus

import (
	"encoding/binary"
	"fmt"
	"sync"
	"time"

	"github.com/things-go/go-modbus"
)

// Client Modbus TCP 客户端接口
type Client interface {
	// Connect 连接到 Modbus TCP 服务器
	Connect() error
	// Disconnect 断开连接
	Disconnect() error
	// IsConnected 检查是否已连接
	IsConnected() bool
	// ReadHoldingRegisters 读取保持寄存器
	// slaveID: 从站ID
	// address: 起始地址
	// quantity: 寄存器数量
	ReadHoldingRegisters(slaveID byte, address uint16, quantity uint16) ([]uint16, error)
	// Reconnect 重新连接
	Reconnect() error
}

// TCPClient Modbus TCP 客户端实现
type TCPClient struct {
	mu          sync.Mutex
	client      modbus.Client
	handler     *modbus.TCPClientHandler
	host        string
	port        int
	timeout     time.Duration
	connected   bool
	autoReconnect bool
	maxRetries  int
	retryDelay  time.Duration
}

// TCPClientOption 客户端配置选项
type TCPClientOption func(*TCPClient)

// WithTimeout 设置连接超时
func WithTimeout(timeout time.Duration) TCPClientOption {
	return func(c *TCPClient) {
		c.timeout = timeout
	}
}

// WithAutoReconnect 设置自动重连
func WithAutoReconnect(autoReconnect bool) TCPClientOption {
	return func(c *TCPClient) {
		c.autoReconnect = autoReconnect
	}
}

// WithMaxRetries 设置最大重试次数
func WithMaxRetries(maxRetries int) TCPClientOption {
	return func(c *TCPClient) {
		c.maxRetries = maxRetries
	}
}

// WithRetryDelay 设置重试延迟
func WithRetryDelay(retryDelay time.Duration) TCPClientOption {
	return func(c *TCPClient) {
		c.retryDelay = retryDelay
	}
}

// NewTCPClient 创建新的 Modbus TCP 客户端
// host: Modbus TCP 服务器地址
// port: Modbus TCP 服务器端口
// options: 配置选项
func NewTCPClient(host string, port int, options ...TCPClientOption) *TCPClient {
	c := &TCPClient{
		host:          host,
		port:          port,
		timeout:       5 * time.Second,
		autoReconnect: true,
		maxRetries:    3,
		retryDelay:    1 * time.Second,
	}

	for _, opt := range options {
		opt(c)
	}

	return c
}

// Connect 连接到 Modbus TCP 服务器
func (c *TCPClient) Connect() error {
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.connected {
		return nil
	}

	addr := fmt.Sprintf("%s:%d", c.host, c.port)
	handler := modbus.NewTCPClientHandler(addr)
	handler.Timeout = c.timeout
	handler.SlaveID = 1

	if err := handler.Connect(); err != nil {
		return fmt.Errorf("failed to connect to modbus server %s: %w", addr, err)
	}

	c.handler = handler
	c.client = modbus.NewClient(handler)
	c.connected = true

	return nil
}

// Disconnect 断开连接
func (c *TCPClient) Disconnect() error {
	c.mu.Lock()
	defer c.mu.Unlock()

	if !c.connected {
		return nil
	}

	if c.handler != nil {
		if err := c.handler.Close(); err != nil {
			return fmt.Errorf("failed to close modbus connection: %w", err)
		}
	}

	c.connected = false
	c.client = nil
	c.handler = nil

	return nil
}

// IsConnected 检查是否已连接
func (c *TCPClient) IsConnected() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.connected
}

// ReadHoldingRegisters 读取保持寄存器
// slaveID: 从站ID
// address: 起始地址
// quantity: 寄存器数量（最大125）
func (c *TCPClient) ReadHoldingRegisters(slaveID byte, address uint16, quantity uint16) ([]uint16, error) {
	if quantity == 0 || quantity > 125 {
		return nil, ErrInvalidQuantity
	}

	var results []uint16
	var err error

	for attempt := 0; attempt <= c.maxRetries; attempt++ {
		results, err = c.readHoldingRegistersOnce(slaveID, address, quantity)
		if err == nil {
			return results, nil
		}

		if !c.autoReconnect {
			return nil, err
		}

		if attempt < c.maxRetries {
			time.Sleep(c.retryDelay)
			if reconnectErr := c.Reconnect(); reconnectErr != nil {
				continue
			}
		}
	}

	return nil, fmt.Errorf("failed to read holding registers after %d attempts: %w", c.maxRetries+1, err)
}

// readHoldingRegistersOnce 单次读取保持寄存器
func (c *TCPClient) readHoldingRegistersOnce(slaveID byte, address uint16, quantity uint16) ([]uint16, error) {
	c.mu.Lock()
	defer c.mu.Unlock()

	if !c.connected || c.client == nil {
		return nil, ErrClientNotConnected
	}

	c.handler.SlaveID = slaveID

	results, err := c.client.ReadHoldingRegisters(address, quantity)
	if err != nil {
		c.connected = false
		return nil, fmt.Errorf("read holding registers failed: %w", err)
	}

	values := make([]uint16, quantity)
	for i := uint16(0); i < quantity; i++ {
		values[i] = binary.BigEndian.Uint16(results[i*2 : (i+1)*2])
	}

	return values, nil
}

// Reconnect 重新连接
func (c *TCPClient) Reconnect() error {
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.handler != nil {
		_ = c.handler.Close()
	}

	c.connected = false
	c.client = nil
	c.handler = nil

	addr := fmt.Sprintf("%s:%d", c.host, c.port)
	handler := modbus.NewTCPClientHandler(addr)
	handler.Timeout = c.timeout
	handler.SlaveID = 1

	if err := handler.Connect(); err != nil {
		return fmt.Errorf("failed to reconnect to modbus server %s: %w", addr, err)
	}

	c.handler = handler
	c.client = modbus.NewClient(handler)
	c.connected = true

	return nil
}

// GetHost 获取主机地址
func (c *TCPClient) GetHost() string {
	return c.host
}

// GetPort 获取端口
func (c *TCPClient) GetPort() int {
	return c.port
}
