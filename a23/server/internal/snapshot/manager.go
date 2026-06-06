package snapshot

import (
	"github.com/blockgame/server/internal/physics"
	"time"
)

type SnapshotManager struct {
	history      []*Snapshot
	maxHistory   int
	currentTick  uint64
	lastSnapshot *Snapshot
}

func NewSnapshotManager(maxHistory int) *SnapshotManager {
	return &SnapshotManager{
		history:     make([]*Snapshot, 0, maxHistory),
		maxHistory:  maxHistory,
		currentTick: 0,
	}
}

func (m *SnapshotManager) Capture(world *physics.World) *Snapshot {
	now := float64(time.Now().UnixNano()) / 1e9
	snap := NewSnapshot(m.currentTick, now)

	for _, body := range world.Bodies {
		justCollided := body.LastCollisionTick > 0 && 
			(world.CurrentTick - body.LastCollisionTick) <= 5

		state := EntityState{
			ID:                body.ID,
			X:                 body.Position.X,
			Y:                 body.Position.Y,
			Rotation:          body.Rotation,
			VX:                body.Velocity.X,
			VY:                body.Velocity.Y,
			AV:                body.AngularVel,
			IsPlayer:          body.IsPlayer,
			PlayerID:          body.PlayerID,
			Width:             body.Width,
			Height:            body.Height,
			Type:              int(body.Type),
			IsSleeping:        body.IsSleeping,
			JustCollided:      justCollided,
			LastCollisionTick: body.LastCollisionTick,
		}
		snap.AddEntity(state)
	}

	m.history = append(m.history, snap)
	if len(m.history) > m.maxHistory {
		m.history = m.history[1:]
	}

	m.lastSnapshot = snap
	m.currentTick++

	return snap
}

func (m *SnapshotManager) GenerateDelta(clientLastTick uint64) *DeltaSnapshot {
	if m.lastSnapshot == nil {
		return nil
	}

	if clientLastTick >= m.lastSnapshot.Tick {
		return nil
	}

	baseSnap := m.findSnapshot(clientLastTick)
	isFull := baseSnap == nil

	delta := NewDeltaSnapshot(m.lastSnapshot.Tick, clientLastTick, m.lastSnapshot.Time, isFull)

	if isFull {
		for _, state := range m.lastSnapshot.Entities {
			delta.Updated = append(delta.Updated, state)
		}
		return delta
	}

	for id, currentState := range m.lastSnapshot.Entities {
		prevState, exists := baseSnap.Entities[id]
		
		forceSync := currentState.JustCollided || 
			(currentState.LastCollisionTick > 0 && 
			 clientLastTick < currentState.LastCollisionTick)
		
		if !exists {
			delta.Updated = append(delta.Updated, currentState)
		} else if forceSync || !currentState.Equals(&prevState) {
			delta.Updated = append(delta.Updated, currentState)
		}
	}

	for id := range baseSnap.Entities {
		if _, exists := m.lastSnapshot.Entities[id]; !exists {
			delta.Removed = append(delta.Removed, id)
		}
	}

	return delta
}

func (m *SnapshotManager) GenerateDeltaFiltered(clientLastTick uint64, visibleEntities map[uint64]bool) *DeltaSnapshot {
	if m.lastSnapshot == nil {
		return nil
	}

	if clientLastTick >= m.lastSnapshot.Tick {
		return nil
	}

	baseSnap := m.findSnapshot(clientLastTick)
	isFull := baseSnap == nil

	delta := NewDeltaSnapshot(m.lastSnapshot.Tick, clientLastTick, m.lastSnapshot.Time, isFull)

	if isFull {
		for _, state := range m.lastSnapshot.Entities {
			if visibleEntities[state.ID] || state.IsPlayer {
				delta.Updated = append(delta.Updated, state)
			}
		}
		return delta
	}

	for id, currentState := range m.lastSnapshot.Entities {
		if !visibleEntities[id] && !currentState.IsPlayer {
			continue
		}

		prevState, exists := baseSnap.Entities[id]
		
		forceSync := currentState.JustCollided || 
			(currentState.LastCollisionTick > 0 && 
			 clientLastTick < currentState.LastCollisionTick)
		
		if !exists {
			delta.Updated = append(delta.Updated, currentState)
		} else if forceSync || !currentState.Equals(&prevState) {
			delta.Updated = append(delta.Updated, currentState)
		}
	}

	for id := range baseSnap.Entities {
		if !visibleEntities[id] {
			continue
		}
		if _, exists := m.lastSnapshot.Entities[id]; !exists {
			delta.Removed = append(delta.Removed, id)
		}
	}

	return delta
}

func (m *SnapshotManager) findSnapshot(tick uint64) *Snapshot {
	for i := len(m.history) - 1; i >= 0; i-- {
		if m.history[i].Tick == tick {
			return m.history[i]
		}
	}
	return nil
}

func (m *SnapshotManager) GetLatestTick() uint64 {
	return m.currentTick - 1
}
