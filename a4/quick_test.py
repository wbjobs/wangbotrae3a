import time
import numpy as np
from n_body import NBodySimulator


def quick_benchmark():
    print("=" * 70)
    print("Quick Performance Test")
    print("=" * 70)
    
    for n in [200, 500, 1000]:
        print(f"\nTesting with {n} bodies:")
        print("-" * 50)
        
        sim_direct = NBodySimulator(num_bodies=n, use_optimization=False, use_bounds=False)
        for _ in range(5):
            sim_direct.step()
        start = time.perf_counter()
        for _ in range(20):
            sim_direct.step()
        direct_time = time.perf_counter() - start
        direct_fps = 20 / direct_time
        print(f"Direct Sum:    {direct_time:.4f}s for 20 steps | {direct_fps:.2f} FPS")
        
        sim_opt = NBodySimulator(num_bodies=n, use_optimization=True, use_bounds=False, theta=0.5)
        for _ in range(5):
            sim_opt.step()
        start = time.perf_counter()
        for _ in range(20):
            sim_opt.step()
        opt_time = time.perf_counter() - start
        opt_fps = 20 / opt_time
        speedup = direct_time / opt_time
        print(f"Optimized:     {opt_time:.4f}s for 20 steps | {opt_fps:.2f} FPS | Speedup: {speedup:.2f}x")
    
    print("\n" + "=" * 70)
    print("Energy Conservation Test (500 bodies, 200 steps)")
    print("=" * 70)
    
    sim = NBodySimulator(num_bodies=500, use_optimization=True, theta=0.5, use_bounds=False)
    initial_energy = sim.compute_energy()
    print(f"Initial energy: {initial_energy:.4f}")
    
    for i in range(200):
        sim.step()
        if i % 50 == 0:
            current = sim.compute_energy()
            drift = abs((current - initial_energy) / initial_energy) * 100
            print(f"Step {i:>3}: energy = {current:>10.4f}, drift = {drift:>6.4f}%")
    
    final_energy = sim.compute_energy()
    final_drift = abs((final_energy - initial_energy) / initial_energy) * 100
    print(f"\nFinal drift: {final_drift:.4f}%")


if __name__ == "__main__":
    quick_benchmark()
