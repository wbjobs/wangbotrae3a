package quic

import (
	"encoding/json"
	"time"
)

const (
	PacketTypeHello        = 0x01
	PacketTypeOperation  = 0x02
	PacketTypeBatch      = 0x03
	PacketTypeAck        = 0x04
	PacketTypePing       = 0x05
	PacketTypePong       = 0x06
	PacketTypeLatencyProbe = 0x07
	PacketTypeSyncResponse = 0x08
)

type PacketHeader struct {
	Type      uint8     `json:"t"`
	Sequence  uint64    `json:"seq"`
	Timestamp int64     `json:"ts"`
	SessionID string    `json:"sid"`
}

type HelloPacket struct {
	PacketHeader
	UserID   string `json:"uid"`
	SceneID  string `json:"scene"`
	ProtocolVersion int   `json:"v"`
}

type OperationPacket struct {
	PacketHeader
	Operations []OperationData `json:"ops"`
}

type OperationData struct {
	ID          string                 `json:"id"`
	Type        string                 `json:"type"`
	ComponentID string                 `json:"cid"`
	Timestamp   int64                  `json:"ts"`
	VectorClock map[string]int64       `json:"vc"`
	Payload     map[string]interface{} `json:"payload"`
}

type BatchPacket struct {
	PacketHeader
	Operations []OperationData `json:"ops"`
	BatchID    string    `json:"bid"`
	IsOffline  bool      `json:"offline"`
}

type AckPacket struct {
	PacketHeader
	AckSequence uint64   `json:"ack_seq"`
	Success     bool     `json:"ok"`
	AppliedVersion int64 `json:"version"`
}

type LatencyProbe struct {
	PacketHeader
	ProbeID uint64 `json:"probe_id"`
}

type SyncResponsePacket struct {
	PacketHeader
	Success        bool   `json:"ok"`
	AppliedCount   int    `json:"applied"`
	ConflictCount int  `json:"conflicts"`
	NewVersion    int64  `json:"version"`
}

func EncodePacket(v interface{}) ([]byte, error) {
	return json.Marshal(v)
}

func DecodePacket(data []byte, v interface{}) error {
	return json.Unmarshal(data, v)
}

type ChannelMetrics struct {
	RTT            time.Duration
	Jitter         time.Duration
	PacketLoss     float64
	LastPacketTime time.Time
	BytesSent      uint64
	BytesReceived  uint64
}

func (m *ChannelMetrics) UpdateRTT(rtt time.Duration) {
	const alpha = 0.125
	const beta = 0.25

	if m.RTT == 0 {
		m.RTT = rtt
		m.Jitter = rtt / 2
	} else {
		m.Jitter = time.Duration(float64(m.Jitter)*(1-beta) + float64(abs(m.RTT-rtt))*beta)
		m.RTT = time.Duration(float64(m.RTT)*(1-alpha) + float64(rtt)*alpha)
	}
}

func abs(d time.Duration) time.Duration {
	if d < 0 {
		return -d
	}
	return d
}
