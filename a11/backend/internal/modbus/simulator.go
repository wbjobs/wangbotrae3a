package modbus

import (
	"encoding/binary"
	"fmt"
	"math"
	"math/rand"
	"net"
	"sync"
	"time"
)

// DataMode 数据生成模式
type DataMode int

const (
	// ModeFixed 固定值模式
	ModeFixed DataMode = iota
	// ModeIncrement 递增模式
	ModeIncrement
	// ModeDecrement 递减模式
	ModeDecrement
	// ModeSine 正弦波模式
	ModeSine
	// ModeRandom 随机数模式
	ModeRandom
)

// RegisterConfig 寄存器配置
type RegisterConfig struct {
	Address    uint16      // 寄存器地址
	Mode       DataMode    // 数据生成模式
	MinValue   float64     // 最小值（用于随机数、正弦波）
	MaxValue   float64     // 最大值（用于随机数、正弦波）
	Step       float64     // 步长（用于递增/递减）
	CurrentVal float64     // 当前值
	DataType   string      // 数据类型
	ByteOrder  ByteOrder   // 字节序
}

// Simulator Modbus TCP 模拟器接口
type Simulator interface {
	// Start 启动模拟器
	Start() error
	// Stop 停止模拟器
	Stop() error
	// IsRunning 检查是否正在运行
	IsRunning() bool
	// SetRegisterConfig 设置寄存器配置
	SetRegisterConfig(addr uint16, config RegisterConfig)
	// GetRegisterValue 获取寄存器值
	GetRegisterValue(addr uint16) (uint16, error)
	// SetRegisterValue 设置寄存器值
	SetRegisterValue(addr uint16, value uint16)
	// UpdateInterval 设置数据更新间隔
	UpdateInterval(interval time.Duration)
}

// TCPSimulator Modbus TCP 模拟器实现
type TCPSimulator struct {
	mu             sync.RWMutex
	host           string
	port           int
	listener       net.Listener
	registers      []uint16
	registerCount  int
	registerConfigs map[uint16]*RegisterConfig
	running        bool
	updateInterval time.Duration
	stopChan       chan struct{}
	wg             sync.WaitGroup
	connections    map[net.Conn]struct{}
	connMutex      sync.Mutex
	startTime      time.Time
}

// SimulatorOption 模拟器配置选项
type SimulatorOption func(*TCPSimulator)

// WithRegisterCount 设置寄存器数量
func WithRegisterCount(count int) SimulatorOption {
	return func(s *TCPSimulator) {
		s.registerCount = count
	}
}

// WithUpdateInterval 设置数据更新间隔
func WithUpdateInterval(interval time.Duration) SimulatorOption {
	return func(s *TCPSimulator) {
		s.updateInterval = interval
	}
}

// NewTCPSimulator 创建新的 Modbus TCP 模拟器
// host: 监听地址
// port: 监听端口
// options: 配置选项
func NewTCPSimulator(host string, port int, options ...SimulatorOption) *TCPSimulator {
	s := &TCPSimulator{
		host:             host,
		port:             port,
		registerCount:    1000,
		updateInterval:   100 * time.Millisecond,
		registerConfigs:  make(map[uint16]*RegisterConfig),
		connections:      make(map[net.Conn]struct{}),
		stopChan:         make(chan struct{}),
		startTime:        time.Now(),
	}

	for _, opt := range options {
		opt(s)
	}

	s.registers = make([]uint16, s.registerCount)

	return s
}

// Start 启动模拟器
func (s *TCPSimulator) Start() error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.running {
		return nil
	}

	addr := fmt.Sprintf("%s:%d", s.host, s.port)
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return fmt.Errorf("failed to listen on %s: %w", addr, err)
	}

	s.listener = listener
	s.running = true
	s.stopChan = make(chan struct{})
	s.startTime = time.Now()

	s.wg.Add(2)
	go s.acceptConnections()
	go s.updateData()

	return nil
}

// Stop 停止模拟器
func (s *TCPSimulator) Stop() error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if !s.running {
		return nil
	}

	close(s.stopChan)

	if s.listener != nil {
		_ = s.listener.Close()
	}

	s.connMutex.Lock()
	for conn := range s.connections {
		_ = conn.Close()
		delete(s.connections, conn)
	}
	s.connMutex.Unlock()

	s.wg.Wait()
	s.running = false

	return nil
}

// IsRunning 检查是否正在运行
func (s *TCPSimulator) IsRunning() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.running
}

// SetRegisterConfig 设置寄存器配置
func (s *TCPSimulator) SetRegisterConfig(addr uint16, config RegisterConfig) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if int(addr) >= s.registerCount {
		return
	}

	config.Address = addr
	s.registerConfigs[addr] = &config
	s.applyRegisterConfig(&config)
}

// GetRegisterValue 获取寄存器值
func (s *TCPSimulator) GetRegisterValue(addr uint16) (uint16, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	if int(addr) >= s.registerCount {
		return 0, ErrInvalidAddress
	}

	return s.registers[addr], nil
}

// SetRegisterValue 设置寄存器值
func (s *TCPSimulator) SetRegisterValue(addr uint16, value uint16) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if int(addr) >= s.registerCount {
		return
	}

	s.registers[addr] = value
}

// UpdateInterval 设置数据更新间隔
func (s *TCPSimulator) UpdateInterval(interval time.Duration) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.updateInterval = interval
}

// applyRegisterConfig 应用寄存器配置，设置初始值
func (s *TCPSimulator) applyRegisterConfig(config *RegisterConfig) {
	var uint16Vals []uint16

	switch config.DataType {
	case "float32":
		uint16Vals = Float32ToUint16s(float32(config.CurrentVal), config.ByteOrder)
		if int(config.Address)+1 < s.registerCount {
			s.registers[config.Address] = uint16Vals[0]
			s.registers[config.Address+1] = uint16Vals[1]
		}
	case "uint32", "int32":
		buf := make([]byte, 4)
		if config.ByteOrder == BigEndian {
			binary.BigEndian.PutUint32(buf, uint32(config.CurrentVal))
		} else {
			binary.LittleEndian.PutUint32(buf, uint32(config.CurrentVal))
		}
		if int(config.Address)+1 < s.registerCount {
			s.registers[config.Address] = binary.BigEndian.Uint16(buf[0:2])
			s.registers[config.Address+1] = binary.BigEndian.Uint16(buf[2:4])
		}
	default:
		s.registers[config.Address] = uint16(config.CurrentVal)
	}
}

// acceptConnections 接受新连接
func (s *TCPSimulator) acceptConnections() {
	defer s.wg.Done()

	for {
		conn, err := s.listener.Accept()
		if err != nil {
			select {
			case <-s.stopChan:
				return
			default:
				continue
			}
		}

		s.connMutex.Lock()
		s.connections[conn] = struct{}{}
		s.connMutex.Unlock()

		s.wg.Add(1)
		go s.handleConnection(conn)
	}
}

// handleConnection 处理客户端连接
func (s *TCPSimulator) handleConnection(conn net.Conn) {
	defer s.wg.Done()
	defer func() {
		_ = conn.Close()
		s.connMutex.Lock()
		delete(s.connections, conn)
		s.connMutex.Unlock()
	}()

	buf := make([]byte, 260)

	for {
		select {
		case <-s.stopChan:
			return
		default:
		}

		_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
		n, err := conn.Read(buf)
		if err != nil {
			return
		}

		if n < 8 {
			continue
		}

		response := s.handleRequest(buf[:n])
		if response != nil {
			_ = conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
			if _, err := conn.Write(response); err != nil {
				return
			}
		}
	}
}

// handleRequest 处理 Modbus TCP 请求
func (s *TCPSimulator) handleRequest(req []byte) []byte {
	if len(req) < 8 {
		return nil
	}

	transactionID := binary.BigEndian.Uint16(req[0:2])
	protocolID := binary.BigEndian.Uint16(req[2:4])
	length := binary.BigEndian.Uint16(req[4:6])
	unitID := req[6]
	functionCode := req[7]

	_ = protocolID
	_ = unitID

	if int(length)+6 != len(req) {
		return nil
	}

	switch functionCode {
	case 0x03:
		return s.handleReadHoldingRegisters(req, transactionID)
	case 0x06:
		return s.handleWriteSingleRegister(req, transactionID)
	case 0x10:
		return s.handleWriteMultipleRegisters(req, transactionID)
	default:
		return s.buildErrorResponse(transactionID, functionCode, 0x01)
	}
}

// handleReadHoldingRegisters 处理读取保持寄存器请求 (功能码 0x03)
func (s *TCPSimulator) handleReadHoldingRegisters(req []byte, transactionID uint16) []byte {
	if len(req) < 12 {
		return s.buildErrorResponse(transactionID, 0x03, 0x03)
	}

	startAddr := binary.BigEndian.Uint16(req[8:10])
	quantity := binary.BigEndian.Uint16(req[10:12])

	if quantity == 0 || quantity > 125 {
		return s.buildErrorResponse(transactionID, 0x03, 0x03)
	}

	if int(startAddr)+int(quantity) > s.registerCount {
		return s.buildErrorResponse(transactionID, 0x03, 0x02)
	}

	s.mu.RLock()
	defer s.mu.RUnlock()

	byteCount := quantity * 2
	response := make([]byte, 9+byteCount)

	binary.BigEndian.PutUint16(response[0:2], transactionID)
	binary.BigEndian.PutUint16(response[2:4], 0)
	binary.BigEndian.PutUint16(response[4:6], uint16(3+byteCount))
	response[6] = 1
	response[7] = 0x03
	response[8] = byte(byteCount)

	for i := uint16(0); i < quantity; i++ {
		addr := startAddr + i
		binary.BigEndian.PutUint16(response[9+i*2:11+i*2], s.registers[addr])
	}

	return response
}

// handleWriteSingleRegister 处理写单个寄存器请求 (功能码 0x06)
func (s *TCPSimulator) handleWriteSingleRegister(req []byte, transactionID uint16) []byte {
	if len(req) < 12 {
		return s.buildErrorResponse(transactionID, 0x06, 0x03)
	}

	addr := binary.BigEndian.Uint16(req[8:10])
	value := binary.BigEndian.Uint16(req[10:12])

	if int(addr) >= s.registerCount {
		return s.buildErrorResponse(transactionID, 0x06, 0x02)
	}

	s.mu.Lock()
	s.registers[addr] = value
	s.mu.Unlock()

	return req
}

// handleWriteMultipleRegisters 处理写多个寄存器请求 (功能码 0x10)
func (s *TCPSimulator) handleWriteMultipleRegisters(req []byte, transactionID uint16) []byte {
	if len(req) < 13 {
		return s.buildErrorResponse(transactionID, 0x10, 0x03)
	}

	startAddr := binary.BigEndian.Uint16(req[8:10])
	quantity := binary.BigEndian.Uint16(req[10:12])
	byteCount := req[12]

	if quantity == 0 || quantity > 123 || int(byteCount) != int(quantity)*2 {
		return s.buildErrorResponse(transactionID, 0x10, 0x03)
	}

	if int(startAddr)+int(quantity) > s.registerCount {
		return s.buildErrorResponse(transactionID, 0x10, 0x02)
	}

	s.mu.Lock()
	for i := uint16(0); i < quantity; i++ {
		addr := startAddr + i
		s.registers[addr] = binary.BigEndian.Uint16(req[13+i*2 : 15+i*2])
	}
	s.mu.Unlock()

	response := make([]byte, 12)
	binary.BigEndian.PutUint16(response[0:2], transactionID)
	binary.BigEndian.PutUint16(response[2:4], 0)
	binary.BigEndian.PutUint16(response[4:6], 6)
	response[6] = 1
	response[7] = 0x10
	binary.BigEndian.PutUint16(response[8:10], startAddr)
	binary.BigEndian.PutUint16(response[10:12], quantity)

	return response
}

// buildErrorResponse 构建错误响应
func (s *TCPSimulator) buildErrorResponse(transactionID uint16, functionCode byte, errorCode byte) []byte {
	response := make([]byte, 9)
	binary.BigEndian.PutUint16(response[0:2], transactionID)
	binary.BigEndian.PutUint16(response[2:4], 0)
	binary.BigEndian.PutUint16(response[4:6], 3)
	response[6] = 1
	response[7] = functionCode | 0x80
	response[8] = errorCode
	return response
}

// updateData 更新模拟数据
func (s *TCPSimulator) updateData() {
	defer s.wg.Done()

	ticker := time.NewTicker(s.updateInterval)
	defer ticker.Stop()

	for {
		select {
		case <-s.stopChan:
			return
		case <-ticker.C:
			s.generateData()

			s.mu.RLock()
			interval := s.updateInterval
			s.mu.RUnlock()

			if ticker.C != nil {
				ticker.Reset(interval)
			}
		}
	}
}

// generateData 根据配置生成数据
func (s *TCPSimulator) generateData() {
	s.mu.Lock()
	defer s.mu.Unlock()

	elapsed := time.Since(s.startTime).Seconds()

	for addr, config := range s.registerConfigs {
		if int(addr) >= s.registerCount {
			continue
		}

		switch config.Mode {
		case ModeFixed:
			config.CurrentVal = config.CurrentVal

		case ModeIncrement:
			config.CurrentVal += config.Step
			if config.CurrentVal > config.MaxValue {
				config.CurrentVal = config.MinValue
			}

		case ModeDecrement:
			config.CurrentVal -= config.Step
			if config.CurrentVal < config.MinValue {
				config.CurrentVal = config.MaxValue
			}

		case ModeSine:
			amplitude := (config.MaxValue - config.MinValue) / 2
			offset := config.MinValue + amplitude
			config.CurrentVal = offset + amplitude*math.Sin(elapsed*config.Step)

		case ModeRandom:
			config.CurrentVal = config.MinValue + rand.Float64()*(config.MaxValue-config.MinValue)
		}

		s.applyRegisterConfig(config)
	}
}

// GetPort 获取实际监听的端口（用于动态端口分配）
func (s *TCPSimulator) GetPort() int {
	s.mu.RLock()
	defer s.mu.RUnlock()

	if s.listener != nil {
		return s.listener.Addr().(*net.TCPAddr).Port
	}
	return s.port
}

// Main 模拟器独立运行入口
// 可以通过 `go run internal/modbus/simulator.go` 直接运行
func Main() {
	sim := NewTCPSimulator(
		"0.0.0.0",
		502,
		WithRegisterCount(2000),
		WithUpdateInterval(100*time.Millisecond),
	)

	sim.SetRegisterConfig(0, RegisterConfig{
		Address:    0,
		Mode:       ModeSine,
		MinValue:   -100,
		MaxValue:   100,
		Step:       1.0,
		CurrentVal: 0,
		DataType:   "float32",
		ByteOrder:  BigEndian,
	})

	sim.SetRegisterConfig(2, RegisterConfig{
		Address:    2,
		Mode:       ModeIncrement,
		MinValue:   0,
		MaxValue:   1000,
		Step:       1,
		CurrentVal: 0,
		DataType:   "uint32",
		ByteOrder:  BigEndian,
	})

	sim.SetRegisterConfig(4, RegisterConfig{
		Address:    4,
		Mode:       ModeRandom,
		MinValue:   0,
		MaxValue:   100,
		CurrentVal: 50,
		DataType:   "uint16",
		ByteOrder:  BigEndian,
	})

	sim.SetRegisterConfig(5, RegisterConfig{
		Address:    5,
		Mode:       ModeDecrement,
		MinValue:   0,
		MaxValue:   360,
		Step:       2,
		CurrentVal: 360,
		DataType:   "uint16",
		ByteOrder:  BigEndian,
	})

	if err := sim.Start(); err != nil {
		fmt.Printf("Failed to start simulator: %v\n", err)
		return
	}
	defer sim.Stop()

	fmt.Printf("Modbus TCP Simulator running on port %d...\n", sim.GetPort())
	fmt.Println("Registers configured:")
	fmt.Println("  0-1: Sine wave (float32), range -100 to 100")
	fmt.Println("  2-3: Increment counter (uint32), range 0 to 1000")
	fmt.Println("  4: Random value (uint16), range 0 to 100")
	fmt.Println("  5: Decrement counter (uint16), range 0 to 360")
	fmt.Println("Press Ctrl+C to stop")

	select {}
}
