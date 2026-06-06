import time
import numpy as np
from n_body import NBodySimulator

print("=" * 60)
print("Quick Performance Test")
print("=" * 60)

for n in [300, 500]:
    print(f"\nN = {n}")
    print("-" * 40)
    
    sim_direct = NBodySimulator(num_bodies=n, use_optimization=False, use_bounds=False)
    for _ in range(2):
        sim_direct.step()
    start = time.perf_counter()
    for _ in range(5):
        sim_direct.step()
    t_direct = time.perf_counter() - start
    fps_direct = 5 / t_direct
    print(f"Direct:   {t_direct:.4f}s, {fps_direct:.1f} FPS")
    
    sim_opt = NBodySimulator(num_bodies=n, use_optimization=True, use_bounds=False)
    for _ in range(2):
        sim_opt.step()
    start = time.perf_counter()
    for _ in range(5):
        sim_opt.step()
    t_opt = time.perf_counter() - start
    fps_opt = 5 / t_opt
    speedup = t_direct / t_opt
    print(f"Optimized: {t_opt:.4f}s, {fps_opt:.1f} FPS, speedup: {speedup:.2f}x")

print("\n" + "=" * 60)
print("Test complete!")
print("=" * 60)
