package game

import (
	"encoding/json"
	"os"
	"strconv"
)

type BodyConfig struct {
	ID       uint64  `json:"id"`
	Type     string  `json:"type"`
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	Width    float64 `json:"width"`
	Height   float64 `json:"height"`
	Mass     float64 `json:"mass"`
	IsPlayer bool    `json:"isPlayer"`
	IsStatic bool    `json:"isStatic"`
	Color    string  `json:"color"`
	Rotation float64 `json:"rotation"`
}

type LevelConfig struct {
	Name        string       `json:"name"`
	Description string       `json:"description"`
	Width       float64      `json:"width"`
	Height      float64      `json:"height"`
	Gravity     float64      `json:"gravity"`
	Bodies      []BodyConfig `json:"bodies"`
	Blocks      []BodyConfig `json:"blocks"`
}

type adminBlockConfig struct {
	ID       string  `json:"id"`
	Type     string  `json:"type"`
	X        float64 `json:"x"`
	Y        float64 `json:"y"`
	Width    float64 `json:"width"`
	Height   float64 `json:"height"`
	Mass     float64 `json:"mass"`
	IsStatic bool    `json:"isStatic"`
	Color    string  `json:"color"`
	Rotation float64 `json:"rotation"`
}

type adminLevelConfig struct {
	ID          string              `json:"id"`
	Name        string              `json:"name"`
	Description string              `json:"description"`
	Width       float64             `json:"width"`
	Height      float64             `json:"height"`
	Gravity     float64             `json:"gravity"`
	Blocks      []adminBlockConfig  `json:"blocks"`
}

func LoadLevelConfig(path string) (*LevelConfig, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}

	var config LevelConfig
	err = json.Unmarshal(data, &config)
	if err != nil {
		return nil, err
	}

	if len(config.Bodies) == 0 && len(config.Blocks) == 0 {
		var adminConfig adminLevelConfig
		err = json.Unmarshal(data, &adminConfig)
		if err == nil && len(adminConfig.Blocks) > 0 {
			config.Name = adminConfig.Name
			config.Description = adminConfig.Description
			config.Width = adminConfig.Width
			config.Height = adminConfig.Height
			config.Gravity = adminConfig.Gravity
			config.Bodies = convertAdminBlocks(adminConfig.Blocks)
		}
	} else if len(config.Bodies) == 0 && len(config.Blocks) > 0 {
		config.Bodies = convertBlocks(config.Blocks)
	}

	if config.Width == 0 {
		config.Width = 1200
	}
	if config.Height == 0 {
		config.Height = 800
	}

	return &config, nil
}

func convertAdminBlocks(adminBlocks []adminBlockConfig) []BodyConfig {
	bodies := make([]BodyConfig, 0, len(adminBlocks))
	for i, block := range adminBlocks {
		body := BodyConfig{
			ID:       uint64(i + 1),
			Type:     "dynamic",
			X:        block.X,
			Y:        block.Y,
			Width:    block.Width,
			Height:   block.Height,
			Mass:     block.Mass,
			IsStatic: block.IsStatic,
			Color:    block.Color,
			Rotation: block.Rotation,
		}
		if block.IsStatic {
			body.Type = "static"
		}
		if block.Mass <= 0 {
			body.Mass = 1
		}
		if block.Width == 0 {
			body.Width = 50
		}
		if block.Height == 0 {
			body.Height = 50
		}
		bodies = append(bodies, body)
	}
	return bodies
}

func convertBlocks(blocks []BodyConfig) []BodyConfig {
	bodies := make([]BodyConfig, 0, len(blocks))
	for i, block := range blocks {
		body := block
		if body.ID == 0 {
			body.ID = uint64(i + 1)
		}
		if body.Type == "" {
			if body.IsStatic {
				body.Type = "static"
			} else {
				body.Type = "dynamic"
			}
		}
		bodies = append(bodies, body)
	}
	return bodies
}

func parseID(idStr string) uint64 {
	if id, err := strconv.ParseUint(idStr, 10, 64); err == nil {
		return id
	}
	return 0
}
