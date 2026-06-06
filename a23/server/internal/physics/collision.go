package physics

type Collision struct {
	BodyA    *RigidBody
	BodyB    *RigidBody
	Normal   Vec2
	Depth    float64
	ContactA Vec2
	ContactB Vec2
}

func AABBvsAABB(a, b *RigidBody) (*Collision, bool) {
	aMin, aMax := a.GetAABB()
	bMin, bMax := b.GetAABB()

	if aMax.X < bMin.X || aMin.X > bMax.X {
		return nil, false
	}
	if aMax.Y < bMin.Y || aMin.Y > bMax.Y {
		return nil, false
	}

	dx := (bMax.X + bMin.X) - (aMax.X + aMin.X)
	dy := (bMax.Y + bMin.Y) - (aMax.Y + aMin.Y)

	overlapX := (a.Width + b.Width) / 2
	overlapY := (a.Height + b.Height) / 2

	var normal Vec2
	var depth float64

	if abs(dx) < abs(dy) {
		depth = overlapX - abs(dx)
		if dx < 0 {
			normal = Vec2{-1, 0}
		} else {
			normal = Vec2{1, 0}
		}
	} else {
		depth = overlapY - abs(dy)
		if dy < 0 {
			normal = Vec2{0, -1}
		} else {
			normal = Vec2{0, 1}
		}
	}

	return &Collision{
		BodyA:  a,
		BodyB:  b,
		Normal: normal,
		Depth:  depth,
	}, true
}

func ResolveCollision(c *Collision, currentTick uint64) {
	a := c.BodyA
	b := c.BodyB

	if a.Type == Static && b.Type == Static {
		return
	}

	a.LastCollisionTick = currentTick
	b.LastCollisionTick = currentTick
	a.ForceSyncFrames = 10
	b.ForceSyncFrames = 10
	a.IsSleeping = false
	b.IsSleeping = false
	a.SleepTimer = 0
	b.SleepTimer = 0

	relVel := b.Velocity.Sub(a.Velocity)
	velAlongNormal := relVel.Dot(c.Normal)

	if velAlongNormal > 0 {
		return
	}

	e := min(a.Restitution, b.Restitution)
	j := -(1 + e) * velAlongNormal

	invMassA := 0.0
	if a.Mass > 0 {
		invMassA = 1.0 / a.Mass
	}
	invMassB := 0.0
	if b.Mass > 0 {
		invMassB = 1.0 / b.Mass
	}

	j /= invMassA + invMassB

	impulse := c.Normal.Mul(j)

	if a.Type == Dynamic {
		a.Velocity = a.Velocity.Sub(impulse.Mul(invMassA))
	}
	if b.Type == Dynamic {
		b.Velocity = b.Velocity.Add(impulse.Mul(invMassB))
	}

	percent := 0.8
	slop := 0.01
	correction := c.Normal.Mul((max(c.Depth - slop, 0) / (invMassA + invMassB)) * percent)

	if a.Type == Dynamic {
		a.Position = a.Position.Sub(correction.Mul(invMassA))
	}
	if b.Type == Dynamic {
		b.Position = b.Position.Add(correction.Mul(invMassB))
	}
}

func abs(x float64) float64 {
	if x < 0 {
		return -x
	}
	return x
}

func min(a, b float64) float64 {
	if a < b {
		return a
	}
	return b
}

func max(a, b float64) float64 {
	if a > b {
		return a
	}
	return b
}
