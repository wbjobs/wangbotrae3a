package physics

import "time"

type World struct {
	Bodies       []*RigidBody
	Gravity      Vec2
	FixedDT      float64
	Accumulator  float64
	LastTickTime time.Time
	nextBodyID   uint64
	CurrentTick  uint64
}

func NewWorld() *World {
	return &World{
		Bodies:       make([]*RigidBody, 0),
		Gravity:      Vec2{0, 980},
		FixedDT:      1.0 / 60.0,
		Accumulator:  0,
		LastTickTime: time.Now(),
		nextBodyID:   1,
	}
}

func (w *World) AddBody(body *RigidBody) {
	if body.ID == 0 {
		body.ID = w.nextBodyID
		w.nextBodyID++
	}
	w.Bodies = append(w.Bodies, body)
}

func (w *World) RemoveBody(id uint64) {
	for i, b := range w.Bodies {
		if b.ID == id {
			w.Bodies = append(w.Bodies[:i], w.Bodies[i+1:]...)
			return
		}
	}
}

func (w *World) GetBody(id uint64) *RigidBody {
	for _, b := range w.Bodies {
		if b.ID == id {
			return b
		}
	}
	return nil
}

func (w *World) Step() {
	now := time.Now()
	frameTime := now.Sub(w.LastTickTime).Seconds()
	w.LastTickTime = now

	if frameTime > 0.25 {
		frameTime = 0.25
	}

	w.Accumulator += frameTime

	for w.Accumulator >= w.FixedDT {
		w.CurrentTick++
		w.Integrate(w.FixedDT)
		w.CheckCollisions()
		w.UpdateSleepStates(w.FixedDT)
		w.Accumulator -= w.FixedDT
	}
}

func (w *World) UpdateSleepStates(dt float64) {
	const sleepThreshold = 0.5
	const sleepVelocity = 2.0

	for _, b := range w.Bodies {
		if b.Type != Dynamic {
			b.IsSleeping = true
			continue
		}

		if b.ForceSyncFrames > 0 {
			b.ForceSyncFrames--
			b.IsSleeping = false
			b.SleepTimer = 0
			continue
		}

		velMag := b.Velocity.Length()
		angVelMag := abs(b.AngularVel)

		if velMag > sleepVelocity || angVelMag > sleepVelocity {
			b.SleepTimer = 0
			b.IsSleeping = false
		} else {
			b.SleepTimer += dt
			if b.SleepTimer >= sleepThreshold {
				b.IsSleeping = true
			} else {
				b.IsSleeping = false
			}
		}
	}
}

func (w *World) Integrate(dt float64) {
	for _, b := range w.Bodies {
		if b.Type != Dynamic {
			continue
		}

		b.Velocity = b.Velocity.Add(w.Gravity.Mul(dt))

		b.Velocity.X *= b.Friction

		b.Position = b.Position.Add(b.Velocity.Mul(dt))
		b.Rotation += b.AngularVel * dt
	}
}

func (w *World) CheckCollisions() {
	for i := 0; i < len(w.Bodies); i++ {
		for j := i + 1; j < len(w.Bodies); j++ {
			a := w.Bodies[i]
			b := w.Bodies[j]

			if a.Type == Static && b.Type == Static {
				continue
			}

			if a.IsSleeping && b.IsSleeping {
				continue
			}

			collision, ok := AABBvsAABB(a, b)
			if ok {
				ResolveCollision(collision, w.CurrentTick)
			}
		}
	}
}
