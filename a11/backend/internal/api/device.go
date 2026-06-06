package api

import (
	"iot-gateway/pkg/types"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func (h *Handler) GetDevices(c *gin.Context) {
	devices, err := h.configManager.GetDevices()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, devices)
}

func (h *Handler) GetDevice(c *gin.Context) {
	id := c.Param("id")
	device, err := h.configManager.GetDevice(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Device not found"})
		return
	}
	c.JSON(http.StatusOK, device)
}

func (h *Handler) CreateDevice(c *gin.Context) {
	var device types.DeviceConfig
	if err := c.ShouldBindJSON(&device); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	if device.ID == "" {
		device.ID = uuid.New().String()
	}

	now := time.Now()
	device.CreatedAt = now
	device.UpdatedAt = now
	device.Status = "offline"

	for i := range device.Registers {
		if device.Registers[i].ID == "" {
			device.Registers[i].ID = uuid.New().String()
		}
		device.Registers[i].DeviceID = device.ID
	}

	if err := h.configManager.CreateDevice(&device); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusCreated, device)
}

func (h *Handler) UpdateDevice(c *gin.Context) {
	id := c.Param("id")

	var device types.DeviceConfig
	if err := c.ShouldBindJSON(&device); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	existing, err := h.configManager.GetDevice(id)
	if err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "Device not found"})
		return
	}

	device.ID = id
	device.CreatedAt = existing.CreatedAt
	device.UpdatedAt = time.Now()
	device.Status = existing.Status
	device.LastUpdate = existing.LastUpdate

	for i := range device.Registers {
		if device.Registers[i].ID == "" {
			device.Registers[i].ID = uuid.New().String()
		}
		device.Registers[i].DeviceID = device.ID
	}

	if err := h.configManager.UpdateDevice(&device); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, device)
}

func (h *Handler) DeleteDevice(c *gin.Context) {
	id := c.Param("id")

	if err := h.configManager.DeleteDevice(id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true})
}

func (h *Handler) StartDevice(c *gin.Context) {
	id := c.Param("id")

	if err := h.scheduler.StartTask(id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true})
}

func (h *Handler) StopDevice(c *gin.Context) {
	id := c.Param("id")

	if err := h.scheduler.StopTask(id); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true})
}
