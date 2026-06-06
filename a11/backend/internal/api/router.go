package api

import (
	"iot-gateway/internal/config"
	"iot-gateway/internal/scheduler"
	"net/http"

	"github.com/gin-gonic/gin"
)

type Handler struct {
	configManager *config.Manager
	scheduler     *scheduler.Scheduler
	wsManager     *WebSocketManager
}

func NewHandler(cfgManager *config.Manager, sched *scheduler.Scheduler) *Handler {
	h := &Handler{
		configManager: cfgManager,
		scheduler:     sched,
		wsManager:     NewWebSocketManager(sched),
	}
	go h.wsManager.Start()
	return h
}

func (h *Handler) SetupRouter() *gin.Engine {
	r := gin.Default()

	r.Use(func(c *gin.Context) {
		c.Writer.Header().Set("Access-Control-Allow-Origin", "*")
		c.Writer.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		c.Writer.Header().Set("Access-Control-Allow-Headers", "Origin, Content-Type, Accept, Authorization")
		c.Writer.Header().Set("Access-Control-Expose-Headers", "Content-Length")
		c.Writer.Header().Set("Access-Control-Allow-Credentials", "true")

		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}

		c.Next()
	})

	r.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})

	api := r.Group("/api/v1")
	{
		devices := api.Group("/devices")
		{
			devices.GET("", h.GetDevices)
			devices.GET("/:id", h.GetDevice)
			devices.POST("", h.CreateDevice)
			devices.PUT("/:id", h.UpdateDevice)
			devices.DELETE("/:id", h.DeleteDevice)
			devices.POST("/:id/start", h.StartDevice)
			devices.POST("/:id/stop", h.StopDevice)
		}

		data := api.Group("/data")
		{
			data.GET("/latest", h.GetLatestData)
			data.GET("/history", h.GetHistoryData)
		}

		config := api.Group("/config")
		{
			config.GET("/mqtt", h.GetMqttConfig)
			config.PUT("/mqtt", h.UpdateMqttConfig)
		}

		replay := api.Group("/replay")
		{
			replay.GET("/status", h.GetReplayStatus)
			replay.POST("/trigger", h.TriggerReplay)
		}
	}

	r.GET("/ws/realtime", h.HandleWebSocket)

	return r
}
