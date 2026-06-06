package snapshot

type Snapshot struct {
	Tick    uint64                 `json:"tick"`
	Time    float64                `json:"time"`
	Entities map[uint64]EntityState `json:"entities"`
}

func NewSnapshot(tick uint64, time float64) *Snapshot {
	return &Snapshot{
		Tick:     tick,
		Time:     time,
		Entities: make(map[uint64]EntityState),
	}
}

func (s *Snapshot) AddEntity(state EntityState) {
	s.Entities[state.ID] = state
}

type DeltaSnapshot struct {
	Tick        uint64                 `json:"tick"`
	BaseTick    uint64                 `json:"baseTick"`
	Time        float64                `json:"time"`
	Updated     []EntityState          `json:"updated"`
	Removed     []uint64               `json:"removed"`
	IsFull      bool                   `json:"isFull"`
}

func NewDeltaSnapshot(tick, baseTick uint64, time float64, isFull bool) *DeltaSnapshot {
	return &DeltaSnapshot{
		Tick:     tick,
		BaseTick: baseTick,
		Time:     time,
		Updated:  make([]EntityState, 0),
		Removed:  make([]uint64, 0),
		IsFull:   isFull,
	}
}
