package types

import "time"

type RegisterConfig struct {
	ID       string  `json:"id" gorm:"primaryKey"`
	DeviceID string  `json:"deviceId" gorm:"index"`
	Name     string  `json:"name"`
	Address  uint16  `json:"address"`
	Quantity uint16  `json:"quantity"`
	DataType string  `json:"dataType"`
	Unit     string  `json:"unit"`
}

type DeviceConfig struct {
	ID           string           `json:"id" gorm:"primaryKey"`
	Name         string           `json:"name"`
	IP           string           `json:"ip"`
	Port         int              `json:"port"`
	SlaveID      byte             `json:"slaveId"`
	PollInterval int              `json:"pollInterval"`
	Registers    []RegisterConfig `json:"registers" gorm:"foreignKey:DeviceID"`
	Enabled      bool             `json:"enabled"`
	Status       string           `json:"status"`
	LastUpdate   *time.Time       `json:"lastUpdate,omitempty"`
	CreatedAt    time.Time        `json:"createdAt"`
	UpdatedAt    time.Time        `json:"updatedAt"`
}

type DataPoint struct {
	ID         string    `json:"id" gorm:"primaryKey"`
	DeviceID   string    `json:"deviceId" gorm:"index"`
	RegisterID string    `json:"registerId" gorm:"index"`
	Timestamp  time.Time `json:"timestamp" gorm:"index"`
	Value      float64   `json:"value"`
	RawValue   []byte    `json:"rawValue"`
}

type MqttConfig struct {
	ID          int    `json:"id" gorm:"primaryKey;check:id=1"`
	Broker      string `json:"broker"`
	Port        int    `json:"port"`
	ClientID    string `json:"clientId"`
	Username    string `json:"username,omitempty"`
	Password    string `json:"password,omitempty"`
	TopicPrefix string `json:"topicPrefix"`
	QoS         byte   `json:"qos"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

type WSMessage struct {
	Type    string      `json:"type"`
	Payload interface{} `json:"payload"`
}

type MqttPayload struct {
	DeviceID   string    `json:"deviceId"`
	DeviceName string    `json:"deviceName"`
	RegisterID string    `json:"registerId"`
	RegisterName string  `json:"registerName"`
	Value      float64   `json:"value"`
	Unit       string    `json:"unit"`
	RawValue   []uint16  `json:"rawValue"`
	Timestamp  time.Time `json:"timestamp"`
}
