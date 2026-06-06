import time
import numpy as np
from n_body import NBodySimulator


def benchmark(n_bodies, use_optimization, n_steps=100):
    sim = NBodySimulator(
        num_bodies=n_bodies,
        use_optimization=use_optimization,
        theta=0.5,
        use_bounds=False,
        direct_threshold=200,
    )
    
    for _ in range(10):
        sim.step()
    
    start = time.perf_counter()
    for _ in range(n_steps):
        sim.step()
    elapsed = time.perf_counter() - start
    
    return elapsed, n_steps / elapsed


def main():
    print("=" * 70)
    print("N-Body 模拟性能测试")
    print("=" * 70)
    print(f"{'Algorithm':<25} {'Bodies':>8} {'Time(s)':>12} {'FPS':>10} {'Complexity':>15}")
    print("-" * 75)
    
    test_cases = [50, 100, 200, 500, 1000]
    
    for n in test_cases:
        elapsed_direct, fps_direct = benchmark(n, use_optimization=False, n_steps=50 if n <= 200 else 10)
        print(f"{'Direct Sum (O(N^2))':<25} {n:>8} {elapsed_direct:>12.4f} {fps_direct:>10.2f} {'O(N^2)':>15}")
        
        elapsed_opt, fps_opt = benchmark(n, use_optimization=True, n_steps=100)
        speedup = elapsed_direct / elapsed_opt
        print(f"{'Spatial Hash (Optimized)':<25} {n:>8} {elapsed_opt:>12.4f} {fps_opt:>10.2f} {'O(N + N log N)':>15}  Speedup: {speedup:.2f}x")
        print()
    
    print("=" * 75)
    print("Energy Conservation Test (Spatial Hash, 500 bodies, 1000 steps)")
    print("=" * 75)
    
    sim = NBodySimulator(num_bodies=500, use_optimization=True, theta=0.5, use_bounds=False)
    initial_energy = sim.compute_energy()
    
    for i in range(1000):
        sim.step()
        if i % 200 == 0:
            current_energy = sim.compute_energy()
            drift = abs((current_energy - initial_energy) / initial_energy) * 100
            print(f"步数 {i:>4}: 能量 = {current_energy:>10.4f}, 漂移 = {drift:>6.4f}%")
    
    final_energy = sim.compute_energy()
    final_drift = abs((final_energy - initial_energy) / initial_energy) * 100
    print(f"\n最终能量漂移: {final_drift:.4f}%")
    print(f"初始能量: {initial_energy:.4f}")
    print(f"最终能量: {final_energy:.4f}")


if __name__ == "__main__":
    main()
