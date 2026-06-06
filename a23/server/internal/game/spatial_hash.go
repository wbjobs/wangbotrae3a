package game

import (
	"math"
	"strconv"

	"github.com/blockgame/server/internal/physics"
)

const (
	DefaultCellSize = 200.0
	DefaultViewRange = 600.0
)

type SpatialHash struct {
	cellSize float64
	cells    map[string][]uint64
	entityToCell map[uint64][]string
}

func NewSpatialHash(cellSize float64) *SpatialHash {
	if cellSize <= 0 {
		cellSize = DefaultCellSize
	}
	return &SpatialHash{
		cellSize: cellSize,
		cells: make(map[string][]uint64),
		entityToCell: make(map[uint64][]string),
	}
}

func (sh *SpatialHash) GetCellKey(x, y float64) string {
	cellX := int(math.Floor(x / sh.cellSize))
	cellY := int(math.Floor(y / sh.cellSize))
	return strconv.Itoa(cellX) + "," + strconv.Itoa(cellY)
}

func (sh *SpatialHash) GetCellKeysForRect(x, y, w, h float64) []string {
	minX := x - w/2
	maxX := x + w/2
	minY := y - h/2
	maxY := y + h/2
	
	minCellX := int(math.Floor(minX / sh.cellSize))
	maxCellX := int(math.Floor(maxX / sh.cellSize))
	minCellY := int(math.Floor(minY / sh.cellSize))
	maxCellY := int(math.Floor(maxY / sh.cellSize))
	
	keys := make([]string, 0, (maxCellX-minCellX+1)*(maxCellY-minCellY+1))
	for cx := minCellX; cx <= maxCellX; cx++ {
		for cy := minCellY; cy <= maxCellY; cy++ {
			keys = append(keys, strconv.Itoa(cx)+","+strconv.Itoa(cy))
		}
	}
	return keys
}

func (sh *SpatialHash) Insert(entityID uint64, x, y, w, h float64) {
	sh.Remove(entityID)
	
	keys := sh.GetCellKeysForRect(x, y, w, h)
	sh.entityToCell[entityID] = keys
	
	for _, key := range keys {
		sh.cells[key] = append(sh.cells[key], entityID)
	}
}

func (sh *SpatialHash) Remove(entityID uint64) {
	keys, exists := sh.entityToCell[entityID]
	if !exists {
		return
	}
	
	for _, key := range keys {
		entities := sh.cells[key]
		for i, id := range entities {
			if id == entityID {
				sh.cells[key] = append(entities[:i], entities[i+1:]...)
				break
			}
		}
		if len(sh.cells[key]) == 0 {
			delete(sh.cells, key)
		}
	}
	
	delete(sh.entityToCell, entityID)
}

func (sh *SpatialHash) Query(x, y, range_ float64) []uint64 {
	result := make(map[uint64]bool)
	
	keys := sh.GetCellKeysForRect(x, y, range_*2, range_*2)
	rangeSq := range_ * range_
	
	for _, key := range keys {
		entities, exists := sh.cells[key]
		if !exists {
			continue
		}
		for _, id := range entities {
			result[id] = true
		}
	}
	
	entityIDs := make([]uint64, 0, len(result))
	for id := range result {
		entityIDs = append(entityIDs, id)
	}
	return entityIDs
}

func (sh *SpatialHash) Clear() {
	sh.cells = make(map[string][]uint64)
	sh.entityToCell = make(map[uint64][]string)
}

type AOI struct {
	spatialHash *SpatialHash
	viewRange   float64
}

func NewAOI(cellSize, viewRange float64) *AOI {
	if viewRange <= 0 {
		viewRange = DefaultViewRange
	}
	return &AOI{
		spatialHash: NewSpatialHash(cellSize),
		viewRange:   viewRange,
	}
}

func (a *AOI) UpdateEntity(entityID uint64, body *physics.RigidBody) {
	a.spatialHash.Insert(entityID, body.Position.X, body.Position.Y, body.Width, body.Height)
}

func (a *AOI) RemoveEntity(entityID uint64) {
	a.spatialHash.Remove(entityID)
}

func (a *AOI) GetVisibleEntities(playerX, playerY float64) map[uint64]bool {
	nearby := a.spatialHash.Query(playerX, playerY, a.viewRange)
	visible := make(map[uint64]bool, len(nearby))
	for _, id := range nearby {
		visible[id] = true
	}
	return visible
}

func (a *AOI) Clear() {
	a.spatialHash.Clear()
}

func (a *AOI) UpdateAll(bodies []*physics.RigidBody) {
	a.spatialHash.Clear()
	for _, body := range bodies {
		a.spatialHash.Insert(body.ID, body.Position.X, body.Position.Y, body.Width, body.Height)
	}
}
