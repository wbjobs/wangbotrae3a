package mqtt

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"sync"
	"time"

	mqttclient "github.com/eclipse/paho.mqtt.golang"
	"iot-gateway/internal/config"
	"iot-gateway/pkg/types"
)

// Publisher MQTT 发布者接口
type Publisher interface {
	// Start 启动发布者
	Start() error
	// Stop 停止发布者
	Stop() error
	// Publish 发布消息
	Publish(topicSuffix string, payload interface{}) error
	// PublishWithQoS 发布消息（指定 QoS）
	PublishWithQoS(topicSuffix string, payload interface{}, qos byte) error
	// IsConnected 检查是否已连接
	IsConnected() bool
	// Reconnect 重新连接
	Reconnect() error
}

// PublisherConfig 发布者配置
type PublisherConfig struct {
	Broker      string
	Port        int
	ClientID    string
	Username    string
	Password    string
	TopicPrefix string
	QoS         byte
}

// MQTTPublisher MQTT 发布者实现
type StatusChangeCallback func(online bool)

type MQTTPublisher struct {
	mu             sync.RWMutex
	client         mqttclient.Client
	config         *PublisherConfig
	configManager  *config.Manager
	connected      bool
	stopChan       chan struct{}
	wg             sync.WaitGroup
	reconnectDelay time.Duration
	maxReconnectDelay time.Duration
	statusCallbacks []StatusChangeCallback
	statusMu       sync.RWMutex
}

// PublisherOption 发布者配置选项
type PublisherOption func(*MQTTPublisher)

// WithReconnectDelay 设置重连延迟
func WithReconnectDelay(delay time.Duration) PublisherOption {
	return func(p *MQTTPublisher) {
		p.reconnectDelay = delay
	}
}

// WithMaxReconnectDelay 设置最大重连延迟
func WithMaxReconnectDelay(delay time.Duration) PublisherOption {
	return func(p *MQTTPublisher) {
		p.maxReconnectDelay = delay
	}
}

// NewPublisher 创建新的 MQTT 发布者
// configManager: 配置管理器，用于监听配置变化
// options: 配置选项
func NewPublisher(configManager *config.Manager, options ...PublisherOption) *MQTTPublisher {
	p := &MQTTPublisher{
		configManager:      configManager,
		stopChan:           make(chan struct{}),
		reconnectDelay:     1 * time.Second,
		maxReconnectDelay:  30 * time.Second,
	}

	for _, opt := range options {
		opt(p)
	}

	return p
}

// Start 启动发布者
func (p *MQTTPublisher) Start() error {
	p.mu.Lock()
	defer p.mu.Unlock()

	if p.connected {
		return nil
	}

	mqttConfig := p.configManager.GetMqttConfig()
	p.config = &PublisherConfig{
		Broker:      mqttConfig.Broker,
		Port:        mqttConfig.Port,
		ClientID:    mqttConfig.ClientID,
		Username:    mqttConfig.Username,
		Password:    mqttConfig.Password,
		TopicPrefix: mqttConfig.TopicPrefix,
		QoS:         mqttConfig.QoS,
	}

	if err := p.connect(); err != nil {
		return fmt.Errorf("failed to connect to MQTT broker: %w", err)
	}

	p.wg.Add(1)
	go p.watchConfigChanges()

	return nil
}

// Stop 停止发布者
func (p *MQTTPublisher) Stop() error {
	p.mu.Lock()
	defer p.mu.Unlock()

	if !p.connected {
		return nil
	}

	close(p.stopChan)
	p.wg.Wait()

	if p.client != nil {
		p.client.Disconnect(250)
	}

	p.connected = false
	p.client = nil
	p.stopChan = make(chan struct{})

	return nil
}

// Publish 发布消息
// topicSuffix: 主题后缀，会与 TopicPrefix 拼接成完整主题
// payload: 消息内容，会被序列化为 JSON
func (p *MQTTPublisher) Publish(topicSuffix string, payload interface{}) error {
	p.mu.RLock()
	qos := p.config.QoS
	p.mu.RUnlock()

	return p.PublishWithQoS(topicSuffix, payload, qos)
}

// PublishWithQoS 发布消息（指定 QoS）
// topicSuffix: 主题后缀，会与 TopicPrefix 拼接成完整主题
// payload: 消息内容，会被序列化为 JSON
// qos: 消息质量等级 (0, 1, 2)
func (p *MQTTPublisher) PublishWithQoS(topicSuffix string, payload interface{}, qos byte) error {
	p.mu.RLock()
	defer p.mu.RUnlock()

	if !p.connected || p.client == nil {
		return fmt.Errorf("mqtt publisher not connected")
	}

	topic := p.buildTopic(topicSuffix)

	data, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("failed to marshal payload: %w", err)
	}

	token := p.client.Publish(topic, qos, false, data)
	go func() {
		token.Wait()
		if token.Error() != nil {
			log.Printf("MQTT publish error for topic %s: %v", topic, token.Error())
		}
	}()

	return nil
}

// PublishMqttPayload 发布 MqttPayload 类型的消息
// 这是一个便捷方法，自动构建主题路径
func (p *MQTTPublisher) PublishMqttPayload(payload *types.MqttPayload) error {
	if payload == nil {
		return fmt.Errorf("payload is nil")
	}

	topicSuffix := fmt.Sprintf("%s/%s", payload.DeviceID, payload.RegisterID)
	return p.Publish(topicSuffix, payload)
}

// IsConnected 检查是否已连接
func (p *MQTTPublisher) IsConnected() bool {
	p.mu.RLock()
	defer p.mu.RUnlock()
	return p.connected && p.client != nil && p.client.IsConnectionOpen()
}

// Reconnect 重新连接
func (p *MQTTPublisher) Reconnect() error {
	p.mu.Lock()
	defer p.mu.Unlock()

	if p.client != nil {
		p.client.Disconnect(100)
	}

	p.connected = false
	p.client = nil

	return p.connect()
}

// connect 连接到 MQTT broker
func (p *MQTTPublisher) connect() error {
	opts := mqttclient.NewClientOptions()

	brokerURL := fmt.Sprintf("tcp://%s:%d", p.config.Broker, p.config.Port)
	opts.AddBroker(brokerURL)
	opts.SetClientID(p.config.ClientID)

	if p.config.Username != "" {
		opts.SetUsername(p.config.Username)
	}
	if p.config.Password != "" {
		opts.SetPassword(p.config.Password)
	}

	opts.SetAutoReconnect(false)
	opts.SetConnectTimeout(10 * time.Second)
	opts.SetKeepAlive(30 * time.Second)

	opts.OnConnectionLost = func(client mqttclient.Client, err error) {
		p.mu.Lock()
		p.connected = false
		p.mu.Unlock()

		p.notifyStatusChange(false)
		go p.attemptReconnect()
	}

	opts.OnConnect = func(client mqttclient.Client) {
		p.mu.Lock()
		p.connected = true
		p.mu.Unlock()

		p.notifyStatusChange(true)
	}

	client := mqttclient.NewClient(opts)
	token := client.Connect()

	if token.WaitTimeout(10 * time.Second) {
		if token.Error() != nil {
			return fmt.Errorf("connection timeout: %w", token.Error())
		}
	} else {
		if token.Error() != nil {
			return fmt.Errorf("connection failed: %w", token.Error())
		}
	}

	p.client = client
	p.connected = true

	return nil
}

// attemptReconnect 尝试重连（带指数退避）
func (p *MQTTPublisher) attemptReconnect() {
	delay := p.reconnectDelay
	attempts := 0

	for {
		select {
		case <-p.stopChan:
			return
		default:
		}

		p.mu.RLock()
		isConnected := p.connected
		p.mu.RUnlock()

		if isConnected {
			return
		}

		attempts++

		p.mu.Lock()
		err := p.connect()
		p.mu.Unlock()

		if err == nil {
			return
		}

		select {
		case <-p.stopChan:
			return
		case <-time.After(delay):
		}

		delay *= 2
		if delay > p.maxReconnectDelay {
			delay = p.maxReconnectDelay
		}
	}
}

// watchConfigChanges 监听配置变化，实现热更新
func (p *MQTTPublisher) watchConfigChanges() {
	defer p.wg.Done()

	configChan := p.configManager.ConfigUpdateChan()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	go func() {
		select {
		case <-p.stopChan:
			cancel()
		case <-ctx.Done():
		}
	}()

	for {
		select {
		case <-p.stopChan:
			return
		case <-configChan:
			p.handleConfigUpdate()
		}
	}
}

// handleConfigUpdate 处理配置更新
// 当 broker 地址、端口、topic 前缀等发生变化时，重新连接
func (p *MQTTPublisher) handleConfigUpdate() {
	p.mu.Lock()
	defer p.mu.Unlock()

	mqttConfig := p.configManager.GetMqttConfig()

	newConfig := &PublisherConfig{
		Broker:      mqttConfig.Broker,
		Port:        mqttConfig.Port,
		ClientID:    mqttConfig.ClientID,
		Username:    mqttConfig.Username,
		Password:    mqttConfig.Password,
		TopicPrefix: mqttConfig.TopicPrefix,
		QoS:         mqttConfig.QoS,
	}

	if p.config == nil {
		p.config = newConfig
		if err := p.connect(); err != nil {
			fmt.Printf("Failed to connect after config update: %v\n", err)
		}
		return
	}

	needsReconnect := p.config.Broker != newConfig.Broker ||
		p.config.Port != newConfig.Port ||
		p.config.ClientID != newConfig.ClientID ||
		p.config.Username != newConfig.Username ||
		p.config.Password != newConfig.Password

	p.config = newConfig

	if needsReconnect && p.client != nil {
		p.client.Disconnect(100)
		p.connected = false
		p.client = nil

		if err := p.connect(); err != nil {
			fmt.Printf("Failed to reconnect after config change: %v\n", err)
			go p.attemptReconnect()
		}
	}
}

// buildTopic 构建完整的主题
func (p *MQTTPublisher) buildTopic(suffix string) string {
	if p.config.TopicPrefix == "" {
		return suffix
	}
	if suffix == "" {
		return p.config.TopicPrefix
	}
	return fmt.Sprintf("%s/%s", p.config.TopicPrefix, suffix)
}

// GetConfig 获取当前配置
func (p *MQTTPublisher) GetConfig() *PublisherConfig {
	p.mu.RLock()
	defer p.mu.RUnlock()
	if p.config == nil {
		return nil
	}
	configCopy := *p.config
	return &configCopy
}

func (p *MQTTPublisher) OnStatusChange(callback StatusChangeCallback) {
	p.statusMu.Lock()
	defer p.statusMu.Unlock()
	p.statusCallbacks = append(p.statusCallbacks, callback)
}

func (p *MQTTPublisher) notifyStatusChange(online bool) {
	p.statusMu.RLock()
	callbacks := make([]StatusChangeCallback, len(p.statusCallbacks))
	copy(callbacks, p.statusCallbacks)
	p.statusMu.RUnlock()

	for _, cb := range callbacks {
		go cb(online)
	}
}
