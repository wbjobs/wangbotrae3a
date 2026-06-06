package crdt

import (
	"fmt"
	"sync"
)

type VectorClock struct {
	mu     sync.RWMutex
	clocks map[string]int64
}

func NewVectorClock() *VectorClock {
	return &VectorClock{
		clocks: make(map[string]int64),
	}
}

func (vc *VectorClock) Increment(nodeID string) {
	vc.mu.Lock()
	defer vc.mu.Unlock()
	vc.clocks[nodeID]++
}

func (vc *VectorClock) Get(nodeID string) int64 {
	vc.mu.RLock()
	defer vc.mu.RUnlock()
	return vc.clocks[nodeID]
}

func (vc *VectorClock) Merge(other *VectorClock) {
	vc.mu.Lock()
	defer vc.mu.Unlock()
	other.mu.RLock()
	defer other.mu.RUnlock()

	for nodeID, ts := range other.clocks {
		if ts > vc.clocks[nodeID] {
			vc.clocks[nodeID] = ts
		}
	}
}

func (vc *VectorClock) Compare(other *VectorClock) int {
	vc.mu.RLock()
	defer vc.mu.RUnlock()
	other.mu.RLock()
	defer other.mu.RUnlock()

	hasGreater := false
	hasLess := false

	allNodes := make(map[string]bool)
	for k := range vc.clocks {
		allNodes[k] = true
	}
	for k := range other.clocks {
		allNodes[k] = true
	}

	for nodeID := range allNodes {
		v1 := vc.clocks[nodeID]
		v2 := other.clocks[nodeID]
		if v1 > v2 {
			hasGreater = true
		} else if v1 < v2 {
			hasLess = true
		}
	}

	if hasGreater && hasLess {
		return 0
	}
	if hasGreater {
		return 1
	}
	if hasLess {
		return -1
	}
	return 0
}

func (vc *VectorClock) Clone() *VectorClock {
	vc.mu.RLock()
	defer vc.mu.RUnlock()

	clone := NewVectorClock()
	for k, v := range vc.clocks {
		clone.clocks[k] = v
	}
	return clone
}

func (vc *VectorClock) ToMap() map[string]int64 {
	vc.mu.RLock()
	defer vc.mu.RUnlock()

	result := make(map[string]int64)
	for k, v := range vc.clocks {
		result[k] = v
	}
	return result
}

func (vc *VectorClock) FromMap(m map[string]int64) {
	vc.mu.Lock()
	defer vc.mu.Unlock()
	vc.clocks = make(map[string]int64)
	for k, v := range m {
		vc.clocks[k] = v
	}
}

func (vc *VectorClock) String() string {
	vc.mu.RLock()
	defer vc.mu.RUnlock()
	return fmt.Sprintf("%v", vc.clocks)
}
