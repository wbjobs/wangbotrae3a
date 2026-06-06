package types

import "time"

type PendingMessage struct {
	ID          uint      `json:"id" gorm:"primaryKey;autoIncrement"`
	DeviceID    string    `json:"deviceId" gorm:"index"`
	RegisterID  string    `json:"registerId" gorm:"index"`
	Topic       string    `json:"topic"`
	Payload     string    `json:"payload"`
	CreatedAt   time.Time `json:"createdAt" gorm:"index"`
	PublishedAt *time.Time `json:"publishedAt,omitempty"`
	Status      string    `json:"status" gorm:"default:pending;index"`
	RetryCount  int       `json:"retryCount" gorm:"default:0"`
}

func (PendingMessage) TableName() string {
	return "pending_messages"
}

type ReplayStatus struct {
	MqttOnline       bool  `json:"mqttOnline"`
	PendingCount     int64 `json:"pendingCount"`
	TotalCached      int64 `json:"totalCached"`
	ReplayedCount    int64 `json:"replayedCount"`
	Replaying        bool  `json:"replaying"`
	ReplayProgress   float64 `json:"replayProgress"`
	LastReplayTime   *time.Time `json:"lastReplayTime,omitempty"`
	EstimatedTimeSec int64 `json:"estimatedTimeSec"`
}
