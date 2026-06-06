package config

import (
	"iot-gateway/pkg/database"
	"iot-gateway/pkg/types"
	"sync"
	"time"
)

type Manager struct {
	mu            sync.RWMutex
	mqttConfig    *types.MqttConfig
	subscribers   []chan struct{}
	subMu         sync.RWMutex
}

var manager *Manager
var once sync.Once

func GetManager() *Manager {
	once.Do(func() {
		manager = &Manager{
			subscribers: make([]chan struct{}, 0),
		}
		manager.loadMqttConfig()
	})
	return manager
}

func (m *Manager) loadMqttConfig() {
	var config types.MqttConfig
	database.DB.First(&config, 1)
	m.mqttConfig = &config
}

func (m *Manager) GetMqttConfig() *types.MqttConfig {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.mqttConfig
}

func (m *Manager) UpdateMqttConfig(config *types.MqttConfig) error {
	m.mu.Lock()
	defer m.mu.Unlock()

	config.ID = 1
	if err := database.DB.Save(config).Error; err != nil {
		return err
	}
	m.mqttConfig = config
	m.notifyUpdate()
	return nil
}

func (m *Manager) GetDevices() ([]types.DeviceConfig, error) {
	var devices []types.DeviceConfig
	err := database.DB.Preload("Registers").Find(&devices).Error
	return devices, err
}

func (m *Manager) GetDevice(id string) (*types.DeviceConfig, error) {
	var device types.DeviceConfig
	err := database.DB.Preload("Registers").First(&device, "id = ?", id).Error
	return &device, err
}

func (m *Manager) CreateDevice(device *types.DeviceConfig) error {
	if err := database.DB.Create(device).Error; err != nil {
		return err
	}
	m.notifyUpdate()
	return nil
}

func (m *Manager) UpdateDevice(device *types.DeviceConfig) error {
	tx := database.DB.Begin()
	
	if err := tx.Where("device_id = ?", device.ID).Delete(&types.RegisterConfig{}).Error; err != nil {
		tx.Rollback()
		return err
	}
	
	if err := tx.Save(device).Error; err != nil {
		tx.Rollback()
		return err
	}
	
	tx.Commit()
	m.notifyUpdate()
	return nil
}

func (m *Manager) DeleteDevice(id string) error {
	if err := database.DB.Select("Registers").Delete(&types.DeviceConfig{}, "id = ?", id).Error; err != nil {
		return err
	}
	m.notifyUpdate()
	return nil
}

func (m *Manager) UpdateDeviceStatus(id string, status string) error {
	return database.DB.Model(&types.DeviceConfig{}).Where("id = ?", id).Update("status", status).Error
}

func (m *Manager) UpdateDeviceLastUpdate(id string, lastUpdate time.Time) error {
	return database.DB.Model(&types.DeviceConfig{}).Where("id = ?", id).Update("last_update", lastUpdate).Error
}

func (m *Manager) ConfigUpdateChan() <-chan struct{} {
	ch := make(chan struct{}, 100)
	m.subMu.Lock()
	m.subscribers = append(m.subscribers, ch)
	m.subMu.Unlock()
	return ch
}

func (m *Manager) notifyUpdate() {
	m.subMu.RLock()
	defer m.subMu.RUnlock()

	for _, ch := range m.subscribers {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}
