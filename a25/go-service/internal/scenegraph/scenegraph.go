package scenegraph

import (
	"errors"
	"sync"
	"time"

	"github.com/bim-platform/go-service/internal/crdt"
	"github.com/google/uuid"
)

type Transform struct {
	Position [3]float64
	Rotation [4]float64
	Scale    [3]float64
}

type Material struct {
	ID        string
	Name      string
	Color     [3]float32
	Metallic  float32
	Roughness float32
	Opacity   float32
}

type GeometryData struct {
	LODLevel     int
	GLTFURL      string
	VertexCount  uint32
	TriangleCount uint32
}

type BIMComponent struct {
	ID          string
	ParentID    string
	Name        string
	Type        string
	Transform   Transform
	Children    []string
	Properties  map[string]string
	MaterialID  string
	Geometries  []GeometryData
	Visible     bool
	Version     int64
	ModifiedAt  time.Time
}

type SceneGraph struct {
	mu         sync.RWMutex
	ID         string
	Name       string
	Nodes      map[string]*BIMComponent
	RootID     string
	Version    int64
	Materials  map[string]*Material
	opQueue    *crdt.OperationQueue
	observers  []func(*SceneGraph, *crdt.Operation)
}

func NewSceneGraph(id, name string) *SceneGraph {
	sg := &SceneGraph{
		ID:        id,
		Name:      name,
		Nodes:     make(map[string]*BIMComponent),
		Materials: make(map[string]*Material),
		opQueue:   crdt.NewOperationQueue(),
	}

	root := &BIMComponent{
		ID:         uuid.New().String(),
		Name:       "Root",
		Type:       "root",
		Transform:  Transform{Position: [3]float64{0, 0, 0}, Rotation: [4]float64{0, 0, 0, 1}, Scale: [3]float64{1, 1, 1}},
		Children:   []string{},
		Properties: make(map[string]string),
		Visible:    true,
		Version:    1,
		ModifiedAt: time.Now(),
	}
	sg.RootID = root.ID
	sg.Nodes[root.ID] = root

	return sg
}

func (sg *SceneGraph) AddObserver(fn func(*SceneGraph, *crdt.Operation)) {
	sg.mu.Lock()
	defer sg.mu.Unlock()
	sg.observers = append(sg.observers, fn)
}

func (sg *SceneGraph) GetComponent(id string) (*BIMComponent, bool) {
	sg.mu.RLock()
	defer sg.mu.RUnlock()
	node, exists := sg.Nodes[id]
	return node, exists
}

func (sg *SceneGraph) GetAllComponents() map[string]*BIMComponent {
	sg.mu.RLock()
	defer sg.mu.RUnlock()
	result := make(map[string]*BIMComponent)
	for k, v := range sg.Nodes {
		result[k] = v
	}
	return result
}

func (sg *SceneGraph) ApplyOperation(op *crdt.Operation) error {
	sg.mu.Lock()
	defer sg.mu.Unlock()

	if !sg.opQueue.Enqueue(op) {
		return errors.New("operation already processed")
	}

	for {
		appliedOp, ok := sg.opQueue.ApplyNext()
		if !ok {
			break
		}
		if err := sg.executeOperation(appliedOp); err != nil {
			return err
		}
		sg.notifyObservers(appliedOp)
	}

	return nil
}

func (sg *SceneGraph) executeOperation(op *crdt.Operation) error {
	switch op.Type {
	case "create":
		return sg.executeCreate(op)
	case "delete":
		return sg.executeDelete(op)
	case "update_transform":
		return sg.executeUpdateTransform(op)
	case "update_properties":
		return sg.executeUpdateProperties(op)
	case "update_material":
		return sg.executeUpdateMaterial(op)
	case "add_child":
		return sg.executeAddChild(op)
	case "remove_child":
		return sg.executeRemoveChild(op)
	case "set_visibility":
		return sg.executeSetVisibility(op)
	default:
		return errors.New("unknown operation type")
	}
}

type CreatePayload struct {
	Component *BIMComponent
}

func (sg *SceneGraph) executeCreate(op *crdt.Operation) error {
	payload, ok := op.Payload.(*CreatePayload)
	if !ok {
		return errors.New("invalid create payload")
	}
	if payload.Component == nil {
		return errors.New("component is nil")
	}
	payload.Component.Version = sg.Version
	payload.Component.ModifiedAt = time.Now()
	sg.Nodes[payload.Component.ID] = payload.Component
	sg.Version++
	return nil
}

func (sg *SceneGraph) executeDelete(op *crdt.Operation) error {
	_, exists := sg.Nodes[op.ComponentID]
	if !exists {
		return errors.New("component not found")
	}
	delete(sg.Nodes, op.ComponentID)
	sg.Version++
	return nil
}

type UpdateTransformPayload struct {
	Transform Transform
}

func (sg *SceneGraph) executeUpdateTransform(op *crdt.Operation) error {
	node, exists := sg.Nodes[op.ComponentID]
	if !exists {
		return errors.New("component not found")
	}
	payload, ok := op.Payload.(*UpdateTransformPayload)
	if !ok {
		return errors.New("invalid transform payload")
	}
	node.Transform = payload.Transform
	node.Version = sg.Version
	node.ModifiedAt = time.Now()
	sg.Version++
	return nil
}

type UpdatePropertiesPayload struct {
	Properties map[string]string
}

func (sg *SceneGraph) executeUpdateProperties(op *crdt.Operation) error {
	node, exists := sg.Nodes[op.ComponentID]
	if !exists {
		return errors.New("component not found")
	}
	payload, ok := op.Payload.(*UpdatePropertiesPayload)
	if !ok {
		return errors.New("invalid properties payload")
	}
	for k, v := range payload.Properties {
		node.Properties[k] = v
	}
	node.Version = sg.Version
	node.ModifiedAt = time.Now()
	sg.Version++
	return nil
}

type UpdateMaterialPayload struct {
	MaterialID string
}

func (sg *SceneGraph) executeUpdateMaterial(op *crdt.Operation) error {
	node, exists := sg.Nodes[op.ComponentID]
	if !exists {
		return errors.New("component not found")
	}
	payload, ok := op.Payload.(*UpdateMaterialPayload)
	if !ok {
		return errors.New("invalid material payload")
	}
	node.MaterialID = payload.MaterialID
	node.Version = sg.Version
	node.ModifiedAt = time.Now()
	sg.Version++
	return nil
}

type AddChildPayload struct {
	ChildID string
	Index   int
}

func (sg *SceneGraph) executeAddChild(op *crdt.Operation) error {
	node, exists := sg.Nodes[op.ComponentID]
	if !exists {
		return errors.New("component not found")
	}
	payload, ok := op.Payload.(*AddChildPayload)
	if !ok {
		return errors.New("invalid add child payload")
	}
	if payload.Index < 0 || payload.Index > len(node.Children) {
		payload.Index = len(node.Children)
	}
	node.Children = append(node.Children[:payload.Index], append([]string{payload.ChildID}, node.Children[payload.Index:]...)...)
	node.Version = sg.Version
	node.ModifiedAt = time.Now()
	sg.Version++
	return nil
}

type RemoveChildPayload struct {
	ChildID string
}

func (sg *SceneGraph) executeRemoveChild(op *crdt.Operation) error {
	node, exists := sg.Nodes[op.ComponentID]
	if !exists {
		return errors.New("component not found")
	}
	payload, ok := op.Payload.(*RemoveChildPayload)
	if !ok {
		return errors.New("invalid remove child payload")
	}
	for i, childID := range node.Children {
		if childID == payload.ChildID {
			node.Children = append(node.Children[:i], node.Children[i+1:]...)
			break
		}
	}
	node.Version = sg.Version
	node.ModifiedAt = time.Now()
	sg.Version++
	return nil
}

type SetVisibilityPayload struct {
	Visible bool
}

func (sg *SceneGraph) executeSetVisibility(op *crdt.Operation) error {
	node, exists := sg.Nodes[op.ComponentID]
	if !exists {
		return errors.New("component not found")
	}
	payload, ok := op.Payload.(*SetVisibilityPayload)
	if !ok {
		return errors.New("invalid visibility payload")
	}
	node.Visible = payload.Visible
	node.Version = sg.Version
	node.ModifiedAt = time.Now()
	sg.Version++
	return nil
}

func (sg *SceneGraph) notifyObservers(op *crdt.Operation) {
	for _, observer := range sg.observers {
		go observer(sg, op)
	}
}

func (sg *SceneGraph) GetVectorClock() *crdt.VectorClock {
	return sg.opQueue.GetLastVectorClock()
}

func (sg *SceneGraph) GetPendingOperations() int {
	return sg.opQueue.GetPendingCount()
}
