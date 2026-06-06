package api

import (
	"iot-gateway/pkg/types"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

func (h *Handler) GetMqttConfig(c *gin.Context) {
	config := h.configManager.GetMqttConfig()
	c.JSON(http.StatusOK, config)
}

func (h *Handler) UpdateMqttConfig(c *gin.Context) {
	var config types.MqttConfig
	if err := c.ShouldBindJSON(&config); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	config.UpdatedAt = time.Now()

	if err := h.configManager.UpdateMqttConfig(&config); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, config)
}
