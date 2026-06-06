package physics

type BodyType int

const (
	Static    BodyType = 0
	Kinematic BodyType = 1
	Dynamic   BodyType = 2
)

type RigidBody struct {
	ID                uint64
	Type              BodyType
	Position          Vec2
	Rotation          float64
	Velocity          Vec2
	AngularVel        float64
	Width             float64
	Height            float64
	Mass              float64
	Restitution       float64
	Friction          float64
	IsPlayer          bool
	PlayerID          string
	IsSleeping        bool
	SleepTimer        float64
	LastCollisionTick uint64
	ForceSyncFrames   int
}

func NewRigidBody(id uint64, bodyType BodyType, x, y, w, h float64) *RigidBody {
	mass := 1.0
	if bodyType == Static {
		mass = 0
	}
	return &RigidBody{
		ID:                id,
		Type:              bodyType,
		Position:          Vec2{x, y},
		Rotation:          0,
		Velocity:          Vec2{0, 0},
		AngularVel:        0,
		Width:             w,
		Height:            h,
		Mass:              mass,
		Restitution:       0.2,
		Friction:          0.8,
		IsSleeping:        false,
		SleepTimer:        0,
		LastCollisionTick: 0,
		ForceSyncFrames:   0,
	}
}

func (b *RigidBody) GetAABB() (min, max Vec2) {
	hw := b.Width / 2
	hh := b.Height / 2
	min = Vec2{b.Position.X - hw, b.Position.Y - hh}
	max = Vec2{b.Position.X + hw, b.Position.Y + hh}
	return
}

func (b *RigidBody) ApplyForce(force Vec2) {
	if b.Mass <= 0 || b.Type != Dynamic {
		return
	}
	accel := force.Mul(1.0 / b.Mass)
	b.Velocity = b.Velocity.Add(accel)
}
