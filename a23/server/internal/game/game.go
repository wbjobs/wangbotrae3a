package game

import (
	"log"
	"sync"
	"time"

	"github.com/blockgame/server/internal/physics"
	"github.com/blockgame/server/internal/snapshot"
)

type Player struct {
	ID         string
	BodyID     uint64
	Color      string
	LastSeen   time.Time
	LastAckTick uint64
}

type Game struct {
	World           *physics.World
	SnapshotManager *snapshot.SnapshotManager
	InputBuffer     *InputBuffer
	Players         map[string]*Player
	Level           *LevelConfig
	AOI             *AOI
	ViewRange       float64
	mu              sync.Mutex
	running         bool
	ticker          *time.Ticker
	playerSpawnIdx  int
}

func NewGame(levelConfig *LevelConfig) *Game {
	world := physics.NewWorld()
	if levelConfig.Gravity > 0 {
		world.Gravity = physics.Vec2{X: 0, Y: levelConfig.Gravity}
	}
	snapManager := snapshot.NewSnapshotManager(120)
	aoi := NewAOI(200, 800)

	game := &Game{
		World:           world,
		SnapshotManager: snapManager,
		InputBuffer:     NewInputBuffer(),
		Players:         make(map[string]*Player),
		Level:           levelConfig,
		AOI:             aoi,
		ViewRange:       800,
		playerSpawnIdx:  0,
	}

	game.loadLevel()

	return game
}

func (g *Game) loadLevel() {
	for _, bc := range g.Level.Bodies {
		var bodyType physics.BodyType
		switch bc.Type {
		case "static":
			bodyType = physics.Static
		case "kinematic":
			bodyType = physics.Kinematic
		default:
			bodyType = physics.Dynamic
		}

		body := physics.NewRigidBody(bc.ID, bodyType, bc.X, bc.Y, bc.Width, bc.Height)
		if bc.Mass > 0 {
			body.Mass = bc.Mass
		}
		body.IsPlayer = bc.IsPlayer

		g.World.AddBody(body)
	}
}

func (g *Game) AddPlayer(playerID string) (uint64, bool) {
	g.mu.Lock()
	defer g.mu.Unlock()

	if _, exists := g.Players[playerID]; exists {
		return 0, false
	}

	spawnPoints := []physics.Vec2{
		{X: 200, Y: 200},
		{X: 600, Y: 200},
		{X: 400, Y: 200},
		{X: 800, Y: 200},
	}

	spawn := spawnPoints[g.playerSpawnIdx%len(spawnPoints)]
	g.playerSpawnIdx++

	colors := []string{"#FF6B6B", "#4ECDC4", "#45B7D1", "#96CEB4"}
	color := colors[(g.playerSpawnIdx-1)%len(colors)]

	body := physics.NewRigidBody(0, physics.Dynamic, spawn.X, spawn.Y, 50, 50)
	body.Mass = 1.0
	body.IsPlayer = true
	body.PlayerID = playerID
	body.Restitution = 0.1
	body.Friction = 0.9

	g.World.AddBody(body)

	g.Players[playerID] = &Player{
		ID:         playerID,
		BodyID:     body.ID,
		Color:      color,
		LastSeen:   time.Now(),
		LastAckTick: 0,
	}

	return body.ID, true
}

func (g *Game) RemovePlayer(playerID string) {
	g.mu.Lock()
	defer g.mu.Unlock()

	player, exists := g.Players[playerID]
	if !exists {
		return
	}

	g.World.RemoveBody(player.BodyID)
	g.InputBuffer.Clear(playerID)
	delete(g.Players, playerID)
}

func (g *Game) AddInput(input PlayerInput) {
	g.mu.Lock()
	defer g.mu.Unlock()

	player, exists := g.Players[input.PlayerID]
	if exists {
		player.LastSeen = time.Now()
	}

	g.InputBuffer.Add(input)
}

func (g *Game) ProcessInput() {
	g.mu.Lock()
	defer g.mu.Unlock()

	for playerID := range g.Players {
		inputs := g.InputBuffer.Get(playerID)
		player := g.Players[playerID]
		body := g.World.GetBody(player.BodyID)
		if body == nil {
			continue
		}

		for _, input := range inputs {
			moveForce := physics.Vec2{X: input.MoveX * 500, Y: 0}

			if input.Jump {
				onGround := g.checkGrounded(body)
				if onGround {
					body.Velocity.Y = -400
				}
			}

			body.ApplyForce(moveForce)

			maxSpeed := 300.0
			if body.Velocity.X > maxSpeed {
				body.Velocity.X = maxSpeed
			}
			if body.Velocity.X < -maxSpeed {
				body.Velocity.X = -maxSpeed
			}
		}
	}
}

func (g *Game) checkGrounded(body *physics.RigidBody) bool {
	checkY := body.Position.Y + body.Height/2 + 2
	checkX := body.Position.X

	for _, other := range g.World.Bodies {
		if other.ID == body.ID {
			continue
		}

		min, max := other.GetAABB()
		if checkX >= min.X && checkX <= max.X &&
			checkY >= min.Y && checkY <= max.Y {
			return true
		}
	}

	return false
}

func (g *Game) Tick() {
	g.mu.Lock()
	defer g.mu.Unlock()

	g.ProcessInput()
	g.World.Step()
	g.AOI.UpdateAll(g.World.Bodies)
	g.SnapshotManager.Capture(g.World)
}

func (g *Game) Start() {
	if g.running {
		return
	}
	g.running = true
	g.ticker = time.NewTicker(time.Second / 60)

	go func() {
		for range g.ticker.C {
			if !g.running {
				return
			}
			g.Tick()
		}
	}()
}

func (g *Game) Stop() {
	g.running = false
	if g.ticker != nil {
		g.ticker.Stop()
	}
}

func (g *Game) GetPlayerPosition(playerID string) (float64, float64, bool) {
	g.mu.Lock()
	defer g.mu.Unlock()

	player, exists := g.Players[playerID]
	if !exists {
		return 0, 0, false
	}

	body := g.World.GetBody(player.BodyID)
	if body == nil {
		return 0, 0, false
	}

	return body.Position.X, body.Position.Y, true
}

func (g *Game) GetDeltaSnapshot(playerID string, lastAckTick uint64) *snapshot.DeltaSnapshot {
	g.mu.Lock()
	defer g.mu.Unlock()

	player, exists := g.Players[playerID]
	if exists {
		player.LastAckTick = lastAckTick
	}

	return g.SnapshotManager.GenerateDelta(lastAckTick)
}

func (g *Game) GetDeltaSnapshotAOI(playerID string, lastAckTick uint64, playerX, playerY float64) *snapshot.DeltaSnapshot {
	g.mu.Lock()
	defer g.mu.Unlock()

	player, exists := g.Players[playerID]
	if exists {
		player.LastAckTick = lastAckTick
	}

	visibleEntities := g.AOI.GetVisibleEntities(playerX, playerY)

	return g.SnapshotManager.GenerateDeltaFiltered(lastAckTick, visibleEntities)
}

func (g *Game) SetViewRange(range_ float64) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.ViewRange = range_
	g.AOI = NewAOI(200, range_)
}

func (g *Game) ReloadLevelConfig(newConfig *LevelConfig) {
	g.mu.Lock()
	defer g.mu.Unlock()

	oldBodies := make(map[uint64]*physics.RigidBody)
	for _, body := range g.World.Bodies {
		if body.IsPlayer {
			oldBodies[body.ID] = body
		}
	}

	g.World.Bodies = g.World.Bodies[:0]
	g.World.nextBodyID = 1

	if newConfig.Gravity > 0 {
		g.World.Gravity = physics.Vec2{X: 0, Y: newConfig.Gravity}
	}

	g.Level = newConfig
	g.loadLevel()

	for _, body := range oldBodies {
		g.World.AddBody(body)
	}

	g.World.CurrentTick = 0
	g.SnapshotManager = snapshot.NewSnapshotManager(120)

	log.Printf("Level config reloaded: %s (%.0f x %.0f, gravity: %.0f)", 
		newConfig.Name, newConfig.Width, newConfig.Height, newConfig.Gravity)
}

func (g *Game) UpdateConfig(gravity float64, width float64, height float64) {
	g.mu.Lock()
	defer g.mu.Unlock()

	if gravity > 0 {
		g.World.Gravity = physics.Vec2{X: 0, Y: gravity}
		g.Level.Gravity = gravity
	}
	if width > 0 {
		g.Level.Width = width
	}
	if height > 0 {
		g.Level.Height = height
	}

	for _, body := range g.World.Bodies {
		body.ForceSyncFrames = 60
		body.IsSleeping = false
	}

	log.Printf("Config updated: gravity=%.0f, width=%.0f, height=%.0f", 
		g.Level.Gravity, g.Level.Width, g.Level.Height)
}
