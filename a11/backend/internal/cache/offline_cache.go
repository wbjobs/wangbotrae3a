package cache

import (
	"encoding/json"
	"fmt"
	"iot-gateway/internal/mqtt"
	"iot-gateway/pkg/database"
	"iot-gateway/pkg/types"
	"log"
	"sync"
	"sync/atomic"
	"time"
)

type OfflineCache struct {
	mu             sync.RWMutex
	mqttPublisher  *mqtt.MQTTPublisher
	mqttOnline     int32
	stopChan       chan struct{}
	stopped        chan struct{}
	wg             sync.WaitGroup

	pendingCount   int64
	replayedCount  int64
	totalCached    int64
	replaying      int32
	lastReplayTime *time.Time
}

func NewOfflineCache(mqttPub *mqtt.MQTTPublisher) *OfflineCache {
	return &OfflineCache{
		mqttPublisher: mqttPub,
		stopChan:      make(chan struct{}),
		stopped:       make(chan struct{}),
	}
}

func (oc *OfflineCache) Start() {
	oc.countPending()

	if oc.mqttPublisher != nil {
		oc.mqttPublisher.OnStatusChange(func(online bool) {
			if online {
				atomic.StoreInt32(&oc.mqttOnline, 1)
				log.Println("MQTT back online, starting replay...")
				go oc.replayPendingMessages()
			} else {
				atomic.StoreInt32(&oc.mqttOnline, 0)
				log.Println("MQTT went offline, data will be cached locally")
			}
		})

		if oc.mqttPublisher.IsConnected() {
			atomic.StoreInt32(&oc.mqttOnline, 1)
		}
	}

	oc.wg.Add(1)
	go oc.replayChecker()

	log.Println("Offline cache started")
}

func (oc *OfflineCache) Stop() {
	select {
	case <-oc.stopChan:
		return
	default:
		close(oc.stopChan)
	}

	oc.wg.Wait()
	close(oc.stopped)
	log.Println("Offline cache stopped")
}

func (oc *OfflineCache) IsMqttOnline() bool {
	return atomic.LoadInt32(&oc.mqttOnline) == 1
}

func (oc *OfflineCache) Store(payload *types.MqttPayload) error {
	if payload == nil {
		return fmt.Errorf("payload is nil")
	}

	topic := fmt.Sprintf("%s/%s", payload.DeviceID, payload.RegisterID)
	data, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("failed to marshal payload: %w", err)
	}

	msg := types.PendingMessage{
		DeviceID:   payload.DeviceID,
		RegisterID: payload.RegisterID,
		Topic:      topic,
		Payload:    string(data),
		CreatedAt:  time.Now(),
		Status:     "pending",
		RetryCount: 0,
	}

	if err := database.DB.Create(&msg).Error; err != nil {
		return fmt.Errorf("failed to store pending message: %w", err)
	}

	atomic.AddInt64(&oc.pendingCount, 1)
	atomic.AddInt64(&oc.totalCached, 1)

	return nil
}

func (oc *OfflineCache) replayPendingMessages() {
	if !atomic.CompareAndSwapInt32(&oc.replaying, 0, 1) {
		return
	}
	defer atomic.StoreInt32(&oc.replaying, 0)

	batchSize := 50
	for {
		select {
		case <-oc.stopChan:
			return
		default:
		}

		if !oc.mqttPublisher.IsConnected() {
			log.Println("MQTT disconnected during replay, pausing...")
			return
		}

		var messages []types.PendingMessage
		if err := database.DB.Where("status = ?", "pending").
			Order("created_at asc").
			Limit(batchSize).
			Find(&messages).Error; err != nil {
			log.Printf("Failed to fetch pending messages: %v", err)
			return
		}

		if len(messages) == 0 {
			return
		}

		successCount := 0
		for _, msg := range messages {
			var payload types.MqttPayload
			if err := json.Unmarshal([]byte(msg.Payload), &payload); err != nil {
				database.DB.Model(&msg).Updates(map[string]interface{}{
					"status":      "failed",
					"retry_count": msg.RetryCount + 1,
				})
				continue
			}

			if err := oc.mqttPublisher.PublishMqttPayload(&payload); err != nil {
				if msg.RetryCount >= 5 {
					database.DB.Model(&msg).Updates(map[string]interface{}{
						"status":      "failed",
						"retry_count": msg.RetryCount + 1,
					})
				} else {
					database.DB.Model(&msg).Updates(map[string]interface{}{
						"retry_count": msg.RetryCount + 1,
					})
				}
				continue
			}

			now := time.Now()
			database.DB.Model(&msg).Updates(map[string]interface{}{
				"status":       "published",
				"published_at": now,
			})
			successCount++
			atomic.AddInt64(&oc.replayedCount, 1)
			atomic.AddInt64(&oc.pendingCount, -1)
			oc.mu.Lock()
			oc.lastReplayTime = &now
			oc.mu.Unlock()
		}

		log.Printf("Replayed batch: %d/%d succeeded", successCount, len(messages))

		time.Sleep(100 * time.Millisecond)
	}
}

func (oc *OfflineCache) replayChecker() {
	defer oc.wg.Done()

	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-oc.stopChan:
			return
		case <-ticker.C:
			if oc.mqttPublisher != nil && oc.mqttPublisher.IsConnected() {
				atomic.StoreInt32(&oc.mqttOnline, 1)

				var count int64
				database.DB.Model(&types.PendingMessage{}).Where("status = ?", "pending").Count(&count)
				if count > 0 {
					atomic.StoreInt64(&oc.pendingCount, count)
					go oc.replayPendingMessages()
				}
			}
			oc.countPending()
		}
	}
}

func (oc *OfflineCache) countPending() {
	var count int64
	database.DB.Model(&types.PendingMessage{}).Where("status = ?", "pending").Count(&count)
	atomic.StoreInt64(&oc.pendingCount, count)

	var total int64
	database.DB.Model(&types.PendingMessage{}).Count(&total)
	atomic.StoreInt64(&oc.totalCached, total)

	var replayed int64
	database.DB.Model(&types.PendingMessage{}).Where("status = ?", "published").Count(&replayed)
	atomic.StoreInt64(&oc.replayedCount, replayed)
}

func (oc *OfflineCache) GetStatus() *types.ReplayStatus {
	oc.countPending()

	pendingCount := atomic.LoadInt64(&oc.pendingCount)
	totalCached := atomic.LoadInt64(&oc.totalCached)
	replayedCount := atomic.LoadInt64(&oc.replayedCount)

	var progress float64
	if totalCached > 0 {
		progress = float64(replayedCount) / float64(totalCached) * 100
	}

	var estimatedSec int64
	if atomic.LoadInt32(&oc.replaying) == 1 && pendingCount > 0 {
		estimatedSec = (pendingCount / 50) * 1
	}

	oc.mu.RLock()
	lastReplay := oc.lastReplayTime
	oc.mu.RUnlock()

	return &types.ReplayStatus{
		MqttOnline:       oc.IsMqttOnline(),
		PendingCount:     pendingCount,
		TotalCached:      totalCached,
		ReplayedCount:    replayedCount,
		Replaying:        atomic.LoadInt32(&oc.replaying) == 1,
		ReplayProgress:   progress,
		LastReplayTime:   lastReplay,
		EstimatedTimeSec: estimatedSec,
	}
}

func (oc *OfflineCache) ReplayNow() {
	go oc.replayPendingMessages()
}
