import time
import numpy as np
from n_body import NBodySimulator

print("=" * 70)
print("Large Scale Performance Test")
print("=" * 70)
print()

for n in [500, 1000, 1500, 2000]:
    print(f"\n{'=' * 70}")
    print(f"N = {n}")
    print(f"{'=' * 70}")
    
    if n <= 1000:
        sim_direct = NBodySimulator(num_bodies=n, use_optimization=False, use_bounds=False)
        for _ in range(2):
            sim_direct.step()
        start = time.perf_counter()
        steps = 5 if n <= 1000 else 2
        for _ in range(steps):
            sim_direct.step()
        t_direct = time.perf_counter() - start
        fps_direct = steps / t_direct
        print(f"Direct Sum: {t_direct:.4f}s for {steps} steps, {fps_direct:.1f} FPS")
    else:
        print("Direct Sum: skipped (too slow)")
        fps_direct = 0
    
    sim_opt = NBodySimulator(num_bodies=n, use_optimization=True, use_bounds=False)
    for _ in range(2):
        sim_opt.step()
    start = time.perf_counter()
    steps = 5
    for _ in range(steps):
        sim_opt.step()
    t_opt = time.perf_counter() - start
    fps_opt = steps / t_opt
    
    if fps_direct > 0:
        speedup = t_direct / t_opt
        print(f"Optimized:  {t_opt:.4f}s for {steps} steps, {fps_opt:.1f} FPS, speedup: {speedup:.2f}x")
    else:
        print(f"Optimized:  {t_opt:.4f}s for {steps} steps, {fps_opt:.1f} FPS")
    
    init_e = sim_opt.compute_energy()
    for _ in range(20):
        sim_opt.step()
    final_e = sim_opt.compute_energy()
    drift = abs((final_e - init_e) / init_e) * 100
    print(f"Energy drift after 20 steps: {drift:.4f}%")

print("\n" + "=" * 70)
print("Test complete!")
print("=" * 70)
