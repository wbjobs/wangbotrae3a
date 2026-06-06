import time
import numpy as np
from n_body import NBodySimulator


def benchmark():
    print("=" * 70)
    print("Performance Benchmark - Spatial Hash Optimization")
    print("=" * 70)
    print()
    
    test_sizes = [100, 300, 500, 800, 1000]
    theta = 0.5
    
    print(f"{'N':>6} | {'Algorithm':<18} | {'Time(s)':>10} | {'FPS':>10} | {'Speedup':>10}")
    print("-" * 70)
    
    for n in test_sizes:
        sim_direct = NBodySimulator(num_bodies=n, use_optimization=False, use_bounds=False)
        for _ in range(3):
            sim_direct.step()
        
        start = time.perf_counter()
        for _ in range(10):
            sim_direct.step()
        direct_time = time.perf_counter() - start
        direct_fps = 10 / direct_time
        
        print(f"{n:>6} | {'Direct Sum':<18} | {direct_time:>10.4f} | {direct_fps:>10.2f} | {'-':>10}")
        
        sim_opt = NBodySimulator(num_bodies=n, use_optimization=True, theta=theta, use_bounds=False)
        for _ in range(3):
            sim_opt.step()
        
        start = time.perf_counter()
        for _ in range(10):
            sim_opt.step()
        opt_time = time.perf_counter() - start
        opt_fps = 10 / opt_time
        speedup = direct_time / opt_time
        
        algo = 'Spatial Hash' if n > 200 else 'Auto (Direct)'
        print(f"{n:>6} | {algo:<18} | {opt_time:>10.4f} | {opt_fps:>10.2f} | {speedup:>10.2f}x")
        print()
    
    print("=" * 70)
    print("Energy Conservation (500 bodies, Spatial Hash, 200 steps)")
    print("=" * 70)
    
    sim = NBodySimulator(num_bodies=500, use_optimization=True, theta=0.5, use_bounds=False)
    initial_energy = sim.compute_energy()
    print(f"Initial energy: {initial_energy:.4f}")
    print()
    
    for i in range(200):
        sim.step()
        if i % 50 == 0:
            current = sim.compute_energy()
            drift = abs((current - initial_energy) / initial_energy) * 100
            print(f"Step {i:>3}: energy = {current:>10.4f}, drift = {drift:>6.4f}%")
    
    final_energy = sim.compute_energy()
    final_drift = abs((final_energy - initial_energy) / initial_energy) * 100
    print(f"\nFinal drift after 200 steps: {final_drift:.4f}%")
    print()
    
    print("=" * 70)
    print("Benchmark Complete")
    print("=" * 70)


if __name__ == "__main__":
    benchmark()
