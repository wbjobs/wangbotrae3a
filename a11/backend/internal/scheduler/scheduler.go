package scheduler

import (
	"encoding/binary"
	"iot-gateway/internal/cache"
	"iot-gateway/internal/config"
	"iot-gateway/internal/modbus"
	"iot-gateway/internal/mqtt"
	"iot-gateway/pkg/database"
	"iot-gateway/pkg/types"
	"log"
	"sync"
	"time"

	"github.com/google/uuid"
)

const maxCacheSize = 1000

type Task struct {
	deviceID  string
	device    *types.DeviceConfig
	client    *modbus.TCPClient
	parser    *modbus.DataParser
	stopChan  chan struct{}
	stopped   chan struct{}
	mu        sync.RWMutex
	wg        sync.WaitGroup
}

type Scheduler struct {
	mu            sync.RWMutex
	tasks         map[string]*Task
	cache         map[string]map[string][]types.DataPoint
	cacheMu       sync.RWMutex
	configManager *config.Manager
	mqttPublisher *mqtt.MQTTPublisher
	offlineCache  *cache.OfflineCache
	dataChan      chan *types.DataPoint
	wsChan        chan *types.DataPoint
	configUpdate  <-chan struct{}
	stopChan      chan struct{}
	running       bool
	lastPublished map[string]time.Time
	publishMu     sync.Mutex
}

func NewScheduler(cfgManager *config.Manager, mqttPub *mqtt.MQTTPublisher) *Scheduler {
	oc := cache.NewOfflineCache(mqttPub)

	return &Scheduler{
		tasks:         make(map[string]*Task),
		cache:         make(map[string]map[string][]types.DataPoint),
		configManager: cfgManager,
		mqttPublisher: mqttPub,
		offlineCache:  oc,
		dataChan:      make(chan *types.DataPoint, 2000),
		wsChan:        make(chan *types.DataPoint, 2000),
		configUpdate:  cfgManager.ConfigUpdateChan(),
		stopChan:      make(chan struct{}),
		lastPublished: make(map[string]time.Time),
	}
}

func (s *Scheduler) Start() error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.running {
		return nil
	}

	s.running = true

	devices, err := s.configManager.GetDevices()
	if err != nil {
		log.Printf("Failed to load devices: %v", err)
	} else {
		for i := range devices {
			if devices[i].Enabled {
				s.startTask(&devices[i])
			}
		}
	}

	go s.configUpdateListener()
	go s.dataPersistLoop()
	s.offlineCache.Start()

	log.Println("Scheduler started")
	return nil
}

func (s *Scheduler) Stop() {
	s.mu.Lock()
	defer s.mu.Unlock()

	if !s.running {
		return
	}

	s.running = false
	close(s.stopChan)
	s.offlineCache.Stop()

	for id, task := range s.tasks {
		task.stop()
		delete(s.tasks, id)
	}

	log.Println("Scheduler stopped")
}

func (s *Scheduler) configUpdateListener() {
	for {
		select {
		case <-s.stopChan:
			return
		case <-s.configUpdate:
			log.Println("Config update received, reloading tasks...")
			s.reloadTasks()
		}
	}
}

func (s *Scheduler) reloadTasks() {
	s.mu.Lock()
	defer s.mu.Unlock()

	devices, err := s.configManager.GetDevices()
	if err != nil {
		log.Printf("Failed to load devices during reload: %v", err)
		return
	}

	activeDevices := make(map[string]bool)
	for i := range devices {
		activeDevices[devices[i].ID] = true
		if devices[i].Enabled {
			if task, exists := s.tasks[devices[i].ID]; exists {
				task.stop()
				s.startTask(&devices[i])
			} else {
				s.startTask(&devices[i])
			}
		} else {
			if task, exists := s.tasks[devices[i].ID]; exists {
				task.stop()
				delete(s.tasks, devices[i].ID)
				s.cacheMu.Lock()
				delete(s.cache, devices[i].ID)
				s.cacheMu.Unlock()
			}
		}
	}

	for id, task := range s.tasks {
		if !activeDevices[id] {
			task.stop()
			delete(s.tasks, id)
			s.cacheMu.Lock()
			delete(s.cache, id)
			s.cacheMu.Unlock()
		}
	}
}

func (s *Scheduler) startTask(device *types.DeviceConfig) {
	task := &Task{
		deviceID: device.ID,
		device:   device,
		client:   modbus.NewTCPClient(device.IP, device.Port, modbus.WithAutoReconnect(true)),
		parser:   modbus.NewDataParser(),
		stopChan: make(chan struct{}),
		stopped:  make(chan struct{}),
	}

	s.tasks[device.ID] = task

	s.cacheMu.Lock()
	s.cache[device.ID] = make(map[string][]types.DataPoint)
	s.cacheMu.Unlock()

	task.wg.Add(1)
	go s.runTask(task)
}

func (s *Scheduler) runTask(task *Task) {
	defer task.wg.Done()
	defer close(task.stopped)

	if err := task.client.Connect(); err != nil {
		log.Printf("Failed to connect to device %s: %v", task.deviceID, err)
		s.configManager.UpdateDeviceStatus(task.deviceID, "error")
		return
	}

	s.configManager.UpdateDeviceStatus(task.deviceID, "online")
	log.Printf("Task started for device: %s", task.deviceID)

	task.mu.RLock()
	interval := time.Duration(task.device.PollInterval) * time.Millisecond
	task.mu.RUnlock()

	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	defer task.client.Disconnect()

	for {
		select {
		case <-task.stopChan:
			s.configManager.UpdateDeviceStatus(task.deviceID, "offline")
			log.Printf("Task stopped for device: %s", task.deviceID)
			return
		case <-ticker.C:
			s.pollDevice(task)
		}
	}
}

func (s *Scheduler) pollDevice(task *Task) {
	task.mu.RLock()
	device := *task.device
	registers := make([]types.RegisterConfig, len(device.Registers))
	copy(registers, device.Registers)
	task.mu.RUnlock()

	now := time.Now()

	for i := range registers {
		reg := &registers[i]

		rawValues, err := task.client.ReadHoldingRegisters(device.SlaveID, reg.Address, reg.Quantity)
		if err != nil {
			log.Printf("Failed to read register %s from device %s: %v", reg.ID, task.deviceID, err)
			continue
		}

		value, err := task.parser.ParseByDataType(rawValues, reg.DataType, modbus.BigEndian)
		if err != nil {
			log.Printf("Failed to parse register %s from device %s: %v", reg.ID, task.deviceID, err)
			continue
		}

		rawBytes := make([]byte, len(rawValues)*2)
		for j, v := range rawValues {
			binary.BigEndian.PutUint16(rawBytes[j*2:], v)
		}

		dataPoint := types.DataPoint{
			ID:         uuid.New().String(),
			DeviceID:   task.deviceID,
			RegisterID: reg.ID,
			Timestamp:  now,
			Value:      value,
			RawValue:   rawBytes,
		}

		s.addToCache(task.deviceID, reg.ID, dataPoint)

		select {
		case s.dataChan <- &dataPoint:
		default:
		}

		select {
		case s.wsChan <- &dataPoint:
		default:
		}

		if s.mqttPublisher != nil {
			s.publishWithDedup(task.deviceID, reg.ID, &types.MqttPayload{
				DeviceID:     task.deviceID,
				DeviceName:   device.Name,
				RegisterID:   reg.ID,
				RegisterName: reg.Name,
				Value:        value,
				Unit:         reg.Unit,
				RawValue:     rawValues,
				Timestamp:    now,
			})
		}
	}

	s.configManager.UpdateDeviceLastUpdate(task.deviceID, now)
}

func (s *Scheduler) publishWithDedup(deviceID, registerID string, payload *types.MqttPayload) {
	s.publishMu.Lock()
	defer s.publishMu.Unlock()

	key := deviceID + "/" + registerID
	if lastTime, exists := s.lastPublished[key]; exists {
		if payload.Timestamp.Sub(lastTime) < 50*time.Millisecond {
			return
		}
	}
	s.lastPublished[key] = payload.Timestamp

	if s.offlineCache != nil && !s.offlineCache.IsMqttOnline() {
		if err := s.offlineCache.Store(payload); err != nil {
			log.Printf("Failed to store offline cache for %s/%s: %v", deviceID, registerID, err)
		}
		return
	}

	go func(p *types.MqttPayload) {
		if s.mqttPublisher == nil {
			return
		}
		if !s.mqttPublisher.IsConnected() {
			if s.offlineCache != nil {
				if err := s.offlineCache.Store(p); err != nil {
					log.Printf("Failed to store offline cache for %s/%s: %v", p.DeviceID, p.RegisterID, err)
				}
			}
			return
		}
		if err := s.mqttPublisher.PublishMqttPayload(p); err != nil {
			log.Printf("MQTT publish failed for %s/%s: %v", p.DeviceID, p.RegisterID, err)
		}
	}(payload)
}

func (s *Scheduler) addToCache(deviceID, registerID string, point types.DataPoint) {
	s.cacheMu.Lock()
	defer s.cacheMu.Unlock()

	if _, ok := s.cache[deviceID]; !ok {
		s.cache[deviceID] = make(map[string][]types.DataPoint)
	}

	cache := s.cache[deviceID][registerID]
	if len(cache) >= maxCacheSize {
		cache = cache[len(cache)-maxCacheSize+1:]
	}
	cache = append(cache, point)
	s.cache[deviceID][registerID] = cache
}

func (s *Scheduler) dataPersistLoop() {
	batch := make([]types.DataPoint, 0, 100)
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-s.stopChan:
			if len(batch) > 0 {
				s.persistBatch(batch)
			}
			return
		case point := <-s.dataChan:
			batch = append(batch, *point)
			if len(batch) >= 100 {
				s.persistBatch(batch)
				batch = batch[:0]
			}
		case <-ticker.C:
			if len(batch) > 0 {
				s.persistBatch(batch)
				batch = batch[:0]
			}
		}
	}
}

func (s *Scheduler) persistBatch(points []types.DataPoint) {
	if len(points) == 0 {
		return
	}

	if err := database.DB.Create(&points).Error; err != nil {
		log.Printf("Failed to persist data points: %v", err)
	}
}

func (s *Scheduler) StartTask(deviceID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if task, exists := s.tasks[deviceID]; exists {
		select {
		case <-task.stopped:
		default:
			return nil
		}
	}

	device, err := s.configManager.GetDevice(deviceID)
	if err != nil {
		return err
	}

	device.Enabled = true
	if err := s.configManager.UpdateDevice(device); err != nil {
		return err
	}

	s.startTask(device)
	return nil
}

func (s *Scheduler) StopTask(deviceID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	task, exists := s.tasks[deviceID]
	if !exists {
		return nil
	}

	task.stop()
	delete(s.tasks, deviceID)

	s.cacheMu.Lock()
	delete(s.cache, deviceID)
	s.cacheMu.Unlock()

	device, err := s.configManager.GetDevice(deviceID)
	if err == nil {
		device.Enabled = false
		s.configManager.UpdateDevice(device)
	}

	return nil
}

func (s *Scheduler) GetLatestData(deviceID string) []types.DataPoint {
	s.cacheMu.RLock()
	defer s.cacheMu.RUnlock()

	var result []types.DataPoint

	deviceCache, ok := s.cache[deviceID]
	if !ok {
		return result
	}

	for _, points := range deviceCache {
		if len(points) > 0 {
			result = append(result, points[len(points)-1])
		}
	}

	return result
}

func (s *Scheduler) GetAllLatestData() []types.DataPoint {
	s.cacheMu.RLock()
	defer s.cacheMu.RUnlock()

	var result []types.DataPoint

	for _, deviceCache := range s.cache {
		for _, points := range deviceCache {
			if len(points) > 0 {
				result = append(result, points[len(points)-1])
			}
		}
	}

	return result
}

func (s *Scheduler) GetHistoryData(deviceID string, start, end time.Time) []types.DataPoint {
	var result []types.DataPoint

	query := database.DB.Where("device_id = ? AND timestamp BETWEEN ? AND ?", deviceID, start, end)
	query.Order("timestamp desc").Limit(1000).Find(&result)

	return result
}

func (s *Scheduler) WSDataChan() <-chan *types.DataPoint {
	return s.wsChan
}

func (s *Scheduler) GetOfflineCache() *cache.OfflineCache {
	return s.offlineCache
}

func (s *Scheduler) GetReplayStatus() *types.ReplayStatus {
	if s.offlineCache == nil {
		return &types.ReplayStatus{MqttOnline: false}
	}
	return s.offlineCache.GetStatus()
}

func (t *Task) stop() {
	select {
	case <-t.stopChan:
		return
	default:
		close(t.stopChan)
	}

	select {
	case <-t.stopped:
	case <-time.After(10 * time.Second):
		log.Printf("Warning: task for device %s did not stop in time", t.deviceID)
	}
}

func (t *Task) updateDevice(device *types.DeviceConfig) {
	t.mu.Lock()
	defer t.mu.Unlock()

	if t.device.PollInterval != device.PollInterval ||
		t.device.IP != device.IP ||
		t.device.Port != device.Port ||
		t.device.SlaveID != device.SlaveID {

		if t.client != nil {
			t.client.Disconnect()
		}
		t.client = modbus.NewTCPClient(device.IP, device.Port, modbus.WithAutoReconnect(true))
		t.client.Connect()
	}

	t.device = device
}
