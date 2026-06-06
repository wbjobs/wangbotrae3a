package physics

import "math"

type Vec2 struct {
	X, Y float64
}

func (v Vec2) Add(o Vec2) Vec2     { return Vec2{v.X + o.X, v.Y + o.Y} }
func (v Vec2) Sub(o Vec2) Vec2     { return Vec2{v.X - o.X, v.Y - o.Y} }
func (v Vec2) Mul(s float64) Vec2  { return Vec2{v.X * s, v.Y * s} }
func (v Vec2) Dot(o Vec2) float64  { return v.X*o.X + v.Y*o.Y }
func (v Vec2) Length() float64     { return math.Sqrt(v.X*v.X + v.Y*v.Y) }
func (v Vec2) Normalize() Vec2 {
	l := v.Length()
	if l < 1e-6 {
		return Vec2{0, 0}
	}
	return Vec2{v.X / l, v.Y / l}
}
func (v Vec2) LengthSq() float64 { return v.X*v.X + v.Y*v.Y }
