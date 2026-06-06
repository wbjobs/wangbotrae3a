package api

import (
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
)

func (h *Handler) GetLatestData(c *gin.Context) {
	deviceID := c.Query("deviceId")

	var data []gin.H

	if deviceID != "" {
		points := h.scheduler.GetLatestData(deviceID)
		data = make([]gin.H, len(points))
		for i, p := range points {
			data[i] = gin.H{
				"id":         p.ID,
				"deviceId":   p.DeviceID,
				"registerId": p.RegisterID,
				"timestamp":  p.Timestamp.UnixMilli(),
				"value":      p.Value,
				"rawValue":   bytesToUint16Array(p.RawValue),
			}
		}
	} else {
		points := h.scheduler.GetAllLatestData()
		data = make([]gin.H, len(points))
		for i, p := range points {
			data[i] = gin.H{
				"id":         p.ID,
				"deviceId":   p.DeviceID,
				"registerId": p.RegisterID,
				"timestamp":  p.Timestamp.UnixMilli(),
				"value":      p.Value,
				"rawValue":   bytesToUint16Array(p.RawValue),
			}
		}
	}

	c.JSON(http.StatusOK, data)
}

func (h *Handler) GetHistoryData(c *gin.Context) {
	deviceID := c.Query("deviceId")
	if deviceID == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "deviceId is required"})
		return
	}

	startStr := c.Query("start")
	endStr := c.Query("end")

	var start, end time.Time

	if startStr != "" {
		startMs, err := strconv.ParseInt(startStr, 10, 64)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid start timestamp"})
			return
		}
		start = time.UnixMilli(startMs)
	} else {
		start = time.Now().Add(-1 * time.Hour)
	}

	if endStr != "" {
		endMs, err := strconv.ParseInt(endStr, 10, 64)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid end timestamp"})
			return
		}
		end = time.UnixMilli(endMs)
	} else {
		end = time.Now()
	}

	points := h.scheduler.GetHistoryData(deviceID, start, end)
	data := make([]gin.H, len(points))
	for i, p := range points {
		data[i] = gin.H{
			"id":         p.ID,
			"deviceId":   p.DeviceID,
			"registerId": p.RegisterID,
			"timestamp":  p.Timestamp.UnixMilli(),
			"value":      p.Value,
			"rawValue":   bytesToUint16Array(p.RawValue),
		}
	}

	c.JSON(http.StatusOK, data)
}

func bytesToUint16Array(b []byte) []uint16 {
	if len(b) == 0 {
		return []uint16{}
	}
	result := make([]uint16, len(b)/2)
	for i := 0; i < len(b); i += 2 {
		if i+1 < len(b) {
			result[i/2] = uint16(b[i])<<8 | uint16(b[i+1])
		}
	}
	return result
}
