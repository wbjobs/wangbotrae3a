package database

import (
	"iot-gateway/pkg/types"
	"log"
	"os"
	"path/filepath"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

var DB *gorm.DB

func Init() error {
	dbPath := os.Getenv("DB_PATH")
	if dbPath == "" {
		dbPath = "./data/gateway.db"
	}

	if err := os.MkdirAll(filepath.Dir(dbPath), 0755); err != nil {
		return err
	}

	var err error
	DB, err = gorm.Open(sqlite.Open(dbPath), &gorm.Config{})
	if err != nil {
		return err
	}

	log.Println("Database initialized successfully")
	return nil
}

func AutoMigrate() error {
	err := DB.AutoMigrate(
		&types.DeviceConfig{},
		&types.RegisterConfig{},
		&types.DataPoint{},
		&types.MqttConfig{},
		&types.PendingMessage{},
	)
	if err != nil {
		return err
	}

	var count int64
	DB.Model(&types.MqttConfig{}).Count(&count)
	if count == 0 {
		defaultConfig := types.MqttConfig{
			ID:          1,
			Broker:      "localhost",
			Port:        1883,
			ClientID:    "iot-gateway",
			TopicPrefix: "iot/devices",
			QoS:         0,
		}
		DB.Create(&defaultConfig)
	}

	log.Println("Database migration completed")
	return nil
}
