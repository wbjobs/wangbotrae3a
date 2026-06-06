package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

func (h *Handler) GetReplayStatus(c *gin.Context) {
	status := h.scheduler.GetReplayStatus()
	c.JSON(http.StatusOK, status)
}

func (h *Handler) TriggerReplay(c *gin.Context) {
	oc := h.scheduler.GetOfflineCache()
	if oc == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "offline cache not initialized"})
		return
	}

	go func() {
		oc.ReplayNow()
	}()

	c.JSON(http.StatusOK, gin.H{"success": true, "message": "replay triggered"})
}
