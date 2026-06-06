package main

import (
	"context"
	"iot-gateway/internal/api"
	"iot-gateway/internal/config"
	"iot-gateway/internal/modbus"
	"iot-gateway/internal/mqtt"
	"iot-gateway/internal/scheduler"
	"iot-gateway/pkg/database"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/joho/godotenv"
)

func main() {
	if err := godotenv.Load(); err != nil {
		log.Printf("Warning: .env file not found: %v", err)
	}

	serverPort := os.Getenv("SERVER_PORT")
	if serverPort == "" {
		serverPort = "8080"
	}

	if err := database.Init(); err != nil {
		log.Fatalf("Failed to initialize database: %v", err)
	}

	if err := database.AutoMigrate(); err != nil {
		log.Fatalf("Failed to run database migration: %v", err)
	}

	var simulators []*modbus.TCPSimulator
	simulatorEnabled := os.Getenv("MODBUS_SIMULATOR_ENABLED")
	if simulatorEnabled == "true" {
		simPorts := []int{15502, 15503}
		for _, port := range simPorts {
			sim := modbus.NewTCPSimulator("0.0.0.0", port,
				modbus.WithRegisterCount(1000),
				modbus.WithUpdateInterval(100*time.Millisecond),
			)
			sim.SetRegisterConfig(0, modbus.RegisterConfig{
				Address:    0,
				Mode:       modbus.ModeSine,
				MinValue:   -100,
				MaxValue:   100,
				Step:       1.0,
				CurrentVal: 0,
				DataType:   "float32",
				ByteOrder:  modbus.BigEndian,
			})
			sim.SetRegisterConfig(2, modbus.RegisterConfig{
				Address:    2,
				Mode:       modbus.ModeIncrement,
				MinValue:   0,
				MaxValue:   1000,
				Step:       1,
				CurrentVal: 0,
				DataType:   "uint32",
				ByteOrder:  modbus.BigEndian,
			})
			sim.SetRegisterConfig(4, modbus.RegisterConfig{
				Address:    4,
				Mode:       modbus.ModeRandom,
				MinValue:   0,
				MaxValue:   100,
				CurrentVal: 50,
				DataType:   "uint16",
				ByteOrder:  modbus.BigEndian,
			})
			sim.SetRegisterConfig(5, modbus.RegisterConfig{
				Address:    5,
				Mode:       modbus.ModeDecrement,
				MinValue:   0,
				MaxValue:   360,
				Step:       2,
				CurrentVal: 360,
				DataType:   "uint16",
				ByteOrder:  modbus.BigEndian,
			})
			if err := sim.Start(); err != nil {
				log.Printf("Warning: Failed to start Modbus simulator on port %d: %v", port, err)
			} else {
				simulators = append(simulators, sim)
				log.Printf("Modbus simulator started on port %d", port)
			}
		}
	}

	cfgManager := config.GetManager()
	mqttPublisher := mqtt.NewPublisher(cfgManager)
	if err := mqttPublisher.Start(); err != nil {
		log.Printf("Warning: Failed to start MQTT publisher: %v", err)
	}

	sched := scheduler.NewScheduler(cfgManager, mqttPublisher)
	if err := sched.Start(); err != nil {
		log.Fatalf("Failed to start scheduler: %v", err)
	}

	handler := api.NewHandler(cfgManager, sched)
	router := handler.SetupRouter()

	addr := ":" + serverPort
	srv := &http.Server{
		Addr:    addr,
		Handler: router,
	}

	go func() {
		log.Printf("HTTP server starting on %s", addr)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("Failed to start HTTP server: %v", err)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit
	log.Println("Shutting down server...")

	shutdownTimeout, _ := strconv.Atoi(os.Getenv("SHUTDOWN_TIMEOUT"))
	if shutdownTimeout == 0 {
		shutdownTimeout = 10
	}

	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(shutdownTimeout)*time.Second)
	defer cancel()

	if err := srv.Shutdown(ctx); err != nil {
		log.Printf("HTTP server forced to shutdown: %v", err)
	}

	sched.Stop()
	mqttPublisher.Stop()

	for _, sim := range simulators {
		sim.Stop()
	}

	log.Println("Server exited gracefully")
}
