package snapshot

type EntityState struct {
	ID              uint64  `json:"id"`
	X               float64 `json:"x"`
	Y               float64 `json:"y"`
	Rotation        float64 `json:"rotation"`
	VX              float64 `json:"vx,omitempty"`
	VY              float64 `json:"vy,omitempty"`
	AV              float64 `json:"av,omitempty"`
	IsPlayer        bool    `json:"isPlayer,omitempty"`
	PlayerID        string  `json:"playerId,omitempty"`
	Width           float64 `json:"width,omitempty"`
	Height          float64 `json:"height,omitempty"`
	Type            int     `json:"type,omitempty"`
	IsRemoved       bool    `json:"removed,omitempty"`
	IsSleeping      bool    `json:"isSleeping,omitempty"`
	JustCollided    bool    `json:"justCollided,omitempty"`
	LastCollisionTick uint64 `json:"lastCollisionTick,omitempty"`
}

func (s *EntityState) Equals(other *EntityState) bool {
	const epsilon = 0.001
	const velEpsilon = 0.1
	if s.ID != other.ID {
		return false
	}
	if s.IsSleeping != other.IsSleeping {
		return false
	}
	if s.JustCollided != other.JustCollided {
		return false
	}
	if s.LastCollisionTick != other.LastCollisionTick {
		return false
	}
	if abs(s.X-other.X) > epsilon {
		return false
	}
	if abs(s.Y-other.Y) > epsilon {
		return false
	}
	if abs(s.Rotation-other.Rotation) > epsilon {
		return false
	}
	if abs(s.VX-other.VX) > velEpsilon {
		return false
	}
	if abs(s.VY-other.VY) > velEpsilon {
		return false
	}
	if abs(s.AV-other.AV) > velEpsilon {
		return false
	}
	return true
}

func abs(x float64) float64 {
	if x < 0 {
		return -x
	}
	return x
}
