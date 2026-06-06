package network

import "github.com/blockgame/server/internal/snapshot"

const (
	MsgTypeHello       = "hello"
	MsgTypeInput       = "input"
	MsgTypeSnapshot    = "snapshot"
	MsgTypeAck         = "ack"
	MsgTypeWelcome     = "welcome"
	MsgTypeGoodbye     = "goodbye"
	MsgTypePlayerJoin  = "playerJoin"
	MsgTypePlayerLeave = "playerLeave"
	MsgTypePing        = "ping"
	MsgTypePong        = "pong"
	MsgTypeConfigUpdate = "configUpdate"
	MsgTypeLevelUpdate  = "levelUpdate"
	MsgTypeCollision    = "collision"
)

type Message struct {
	Type string      `json:"type"`
	Data interface{} `json:"data"`
}

type HelloMessage struct {
	PlayerID string `json:"playerId"`
}

type WelcomeMessage struct {
	PlayerID string `json:"playerId"`
	BodyID   uint64 `json:"bodyId"`
	Level    struct {
		Width  float64 `json:"width"`
		Height float64 `json:"height"`
	} `json:"level"`
}

type InputMessage struct {
	PlayerID  string  `json:"playerId"`
	Tick      uint64  `json:"tick"`
	MoveX     float64 `json:"moveX"`
	MoveY     float64 `json:"moveY"`
	Jump      bool    `json:"jump"`
	Timestamp float64 `json:"timestamp"`
}

type AckMessage struct {
	PlayerID string `json:"playerId"`
	Tick     uint64 `json:"tick"`
}

type SnapshotMessage struct {
	Tick     uint64                     `json:"tick"`
	BaseTick uint64                     `json:"baseTick"`
	Time     float64                    `json:"time"`
	Entities []snapshot.EntityState      `json:"entities"`
	Removed  []uint64                   `json:"removed"`
	IsFull   bool                     `json:"isFull"`
}

type PlayerJoinMessage struct {
	PlayerID string `json:"playerId"`
	Color    string `json:"color"`
}

type PlayerLeaveMessage struct {
	PlayerID string `json:"playerId"`
}

type PingMessage struct {
	ClientTime float64 `json:"clientTime"`
}

type PongMessage struct {
	ClientTime float64 `json:"clientTime"`
	ServerTime float64 `json:"serverTime"`
}

type ConfigUpdateMessage struct {
	Gravity  float64 `json:"gravity"`
	Width    float64 `json:"width"`
	Height   float64 `json:"height"`
	LevelID  string  `json:"levelId,omitempty"`
}

type CollisionMessage struct {
	BodyAID    uint64  `json:"bodyAId"`
	BodyBID    uint64  `json:"bodyBId"`
	NormalX    float64 `json:"normalX"`
	NormalY    float64 `json:"normalY"`
	Impulse    float64 `json:"impulse"`
	Timestamp  float64 `json:"timestamp"`
	Tick       uint64  `json:"tick"`
}
