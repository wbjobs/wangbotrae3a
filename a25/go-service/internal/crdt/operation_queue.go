package crdt

import (
	"container/list"
	"sync"
	"time"
)

type Operation struct {
	ID           string
	Type         string
	ComponentID  string
	UserID       string
	Timestamp    int64
	VectorClock  *VectorClock
	Payload      interface{}
	Dependencies []string
}

type OperationQueue struct {
	mu          sync.RWMutex
	pending     *list.List
	applied     map[string]bool
	lastApplied *VectorClock
	observers   []func(*Operation)
}

func NewOperationQueue() *OperationQueue {
	return &OperationQueue{
		pending:     list.New(),
		applied:     make(map[string]bool),
		lastApplied: NewVectorClock(),
	}
}

func (oq *OperationQueue) AddObserver(fn func(*Operation)) {
	oq.mu.Lock()
	defer oq.mu.Unlock()
	oq.observers = append(oq.observers, fn)
}

func (oq *OperationQueue) Enqueue(op *Operation) bool {
	oq.mu.Lock()
	defer oq.mu.Unlock()

	if oq.applied[op.ID] {
		return false
	}

	for e := oq.pending.Front(); e != nil; e = e.Next() {
		if e.Value.(*Operation).ID == op.ID {
			return false
		}
	}

	oq.pending.PushBack(op)
	return true
}

func (oq *OperationQueue) CanApply(op *Operation) bool {
	clockCompare := op.VectorClock.Compare(oq.lastApplied)
	return clockCompare >= 0
}

func (oq *OperationQueue) ApplyNext() (*Operation, bool) {
	oq.mu.Lock()
	defer oq.mu.Unlock()

	for e := oq.pending.Front(); e != nil; e = e.Next() {
		op := e.Value.(*Operation)
		if oq.canApplyInternal(op) {
			oq.pending.Remove(e)
			oq.applied[op.ID] = true
			oq.lastApplied.Merge(op.VectorClock)
			oq.notifyObservers(op)
			return op, true
		}
	}
	return nil, false
}

func (oq *OperationQueue) canApplyInternal(op *Operation) bool {
	for _, depID := range op.Dependencies {
		if !oq.applied[depID] {
			return false
		}
	}
	return true
}

func (oq *OperationQueue) notifyObservers(op *Operation) {
	for _, observer := range oq.observers {
		go observer(op)
	}
}

func (oq *OperationQueue) GetPendingCount() int {
	oq.mu.RLock()
	defer oq.mu.RUnlock()
	return oq.pending.Len()
}

func (oq *OperationQueue) GetAppliedCount() int {
	oq.mu.RLock()
	defer oq.mu.RUnlock()
	return len(oq.applied)
}

func (oq *OperationQueue) CleanOldApplied(before time.Time) {
	oq.mu.Lock()
	defer oq.mu.Unlock()
}

func (oq *OperationQueue) GetLastVectorClock() *VectorClock {
	oq.mu.RLock()
	defer oq.mu.RUnlock()
	return oq.lastApplied.Clone()
}
