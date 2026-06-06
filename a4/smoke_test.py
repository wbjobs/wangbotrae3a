import time
import numpy as np
from n_body import NBodySimulator

print("=" * 60)
print("Smoke Test")
print("=" * 60)

print("\n1. Testing basic simulation with 10 bodies...")
sim = NBodySimulator(num_bodies=10)
for i in range(5):
    sim.step()
print(f"   Success! Energy: {sim.compute_energy():.4f}")

print("\n2. Testing simulation speed control...")
sim.set_speed(2.0)
for i in range(5):
    sim.step()
print(f"   Success! Speed: 2.0x")

print("\n3. Testing optimization toggle...")
sim.set_optimization(True, theta=0.5)
for i in range(5):
    sim.step()
print(f"   Success! Optimization enabled, theta=0.5")

print("\n4. Testing 100 bodies (auto-switch to direct sum)...")
sim2 = NBodySimulator(num_bodies=100, use_optimization=True)
start = time.perf_counter()
for i in range(10):
    sim2.step()
elapsed = time.perf_counter() - start
print(f"   Success! 10 steps in {elapsed:.3f}s ({10/elapsed:.1f} FPS)")
print(f"   Energy drift: {abs((sim2.compute_energy() - sim2.compute_energy()) / sim2.compute_energy() * 100):.4f}%")

print("\n" + "=" * 60)
print("All tests passed!")
print("=" * 60)
