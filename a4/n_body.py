import numpy as np
from dataclasses import dataclass, field
from typing import Optional, List, Tuple
import math


@dataclass
class BodyState:
    positions: np.ndarray
    velocities: np.ndarray
    masses: np.ndarray
    count: int = field(init=False)

    def __post_init__(self):
        self.count = len(self.masses)


@dataclass
class Cell:
    x: float
    y: float
    size: float
    mass: float = 0.0
    com_x: float = 0.0
    com_y: float = 0.0
    body_indices: List[int] = field(default_factory=list)
    children: Optional[List['Cell']] = None

    @property
    def is_leaf(self) -> bool:
        return self.children is None


class SpatialHash:
    def __init__(self, cell_size: float):
        self.cell_size = cell_size
        self.cells: dict = {}

    def clear(self):
        self.cells.clear()

    def insert(self, x: float, y: float, index: int):
        cx = int(math.floor(x / self.cell_size))
        cy = int(math.floor(y / self.cell_size))
        key = (cx, cy)
        if key not in self.cells:
            self.cells[key] = []
        self.cells[key].append(index)

    def get_nearby_cells(self, x: float, y: float, radius: float) -> List[List[int]]:
        cx = int(math.floor(x / self.cell_size))
        cy = int(math.floor(y / self.cell_size))
        cell_radius = int(math.ceil(radius / self.cell_size))
        result = []
        for dx in range(-cell_radius, cell_radius + 1):
            for dy in range(-cell_radius, cell_radius + 1):
                key = (cx + dx, cy + dy)
                if key in self.cells:
                    result.append(self.cells[key])
        return result


class NBodySimulator:
    def __init__(
        self,
        num_bodies: int = 50,
        softening: float = 0.3,
        dt: float = 0.005,
        g: float = 1.0,
        bounds: float = 10.0,
        use_bounds: bool = False,
        use_optimization: bool = True,
        theta: float = 0.5,
        speed: float = 1.0,
        direct_threshold: int = 600,
    ):
        self.softening = softening
        self.dt = dt
        self.g = g
        self.bounds = bounds
        self.use_bounds = use_bounds
        self.use_optimization = use_optimization
        self.theta = theta
        self.speed = speed
        self.direct_threshold = direct_threshold
        self.state: Optional[BodyState] = None
        self._prev_accel: Optional[np.ndarray] = None
        self._spatial_hash = SpatialHash(cell_size=1.5)
        self.initialize_bodies(num_bodies)

    def initialize_bodies(self, num_bodies: int) -> None:
        center = np.array([0.0, 0.0])
        positions = np.random.normal(0, self.bounds * 0.3, (num_bodies, 2))
        
        masses = np.random.uniform(0.5, 3.0, num_bodies)
        total_mass = masses.sum()
        com = (positions * masses[:, np.newaxis]).sum(axis=0) / total_mass
        positions -= com
        
        velocities = np.zeros((num_bodies, 2))
        for i in range(num_bodies):
            r_vec = positions[i] - center
            r = np.linalg.norm(r_vec)
            if r > 0.1:
                tangent = np.array([-r_vec[1], r_vec[0]]) / r
                orbital_speed = np.sqrt(self.g * total_mass / (r + self.softening)) * 0.3
                velocities[i] = tangent * orbital_speed + np.random.normal(0, 0.1, 2)
        
        velocities -= (velocities * masses[:, np.newaxis]).sum(axis=0) / total_mass
        
        self.state = BodyState(
            positions=positions,
            velocities=velocities,
            masses=masses,
        )
        self._prev_accel = None
        self._build_spatial_hash()

    def set_speed(self, speed: float) -> None:
        self.speed = max(0.1, min(10.0, float(speed)))

    def set_optimization(self, enabled: bool, theta: float = 0.5) -> None:
        self.use_optimization = enabled
        self.theta = max(0.1, min(2.0, float(theta)))

    def update_body_count(self, new_count: int) -> None:
        if self.state is None:
            self.initialize_bodies(new_count)
            return

        current_count = self.state.count
        if new_count == current_count:
            return

        if new_count < current_count:
            self.state.positions = self.state.positions[:new_count]
            self.state.velocities = self.state.velocities[:new_count]
            self.state.masses = self.state.masses[:new_count]
        else:
            add_count = new_count - current_count
            new_positions = np.random.normal(0, self.bounds * 0.3, (add_count, 2))
            new_velocities = np.random.normal(0, 0.5, (add_count, 2))
            new_masses = np.random.uniform(0.5, 3.0, add_count)
            self.state.positions = np.vstack([self.state.positions, new_positions])
            self.state.velocities = np.vstack([self.state.velocities, new_velocities])
            self.state.masses = np.hstack([self.state.masses, new_masses])

        self.state.count = new_count
        self._prev_accel = None

    def _build_spatial_hash(self) -> None:
        if self.state is None:
            return
        self._spatial_hash.clear()
        positions = self.state.positions
        for i in range(self.state.count):
            self._spatial_hash.insert(positions[i, 0], positions[i, 1], i)

    def _compute_accelerations_direct(self, positions: np.ndarray, masses: np.ndarray) -> np.ndarray:
        n = len(masses)
        dx = positions[:, 0:1] - positions[:, 0:1].T
        dy = positions[:, 1:2] - positions[:, 1:2].T
        dist_sq = dx ** 2 + dy ** 2 + self.softening ** 2
        inv_dist_cubed = 1.0 / (dist_sq ** 1.5)
        np.fill_diagonal(inv_dist_cubed, 0.0)

        ax = -self.g * (dx * inv_dist_cubed) @ masses
        ay = -self.g * (dy * inv_dist_cubed) @ masses

        return np.column_stack([ax, ay])

    def _compute_accelerations_optimized(self, positions: np.ndarray, masses: np.ndarray) -> np.ndarray:
        n = len(masses)
        if n <= self.direct_threshold:
            return self._compute_accelerations_direct(positions, masses)

        cell_keys = list(self._spatial_hash.cells.keys())
        if len(cell_keys) == 0:
            return np.zeros((n, 2))
        
        cell_idx_to_key = {}
        cell_masses_list = []
        cell_com_x_list = []
        cell_com_y_list = []
        cell_center_x_list = []
        cell_center_y_list = []
        
        for idx, key in enumerate(cell_keys):
            indices = self._spatial_hash.cells[key]
            if len(indices) == 0:
                continue
            idx_arr = np.array(indices)
            m = np.sum(masses[idx_arr])
            if m > 0:
                com_x = np.sum(positions[idx_arr, 0] * masses[idx_arr]) / m
                com_y = np.sum(positions[idx_arr, 1] * masses[idx_arr]) / m
            else:
                com_x, com_y = 0.0, 0.0
            
            cell_idx_to_key[idx] = key
            cell_masses_list.append(m)
            cell_com_x_list.append(com_x)
            cell_com_y_list.append(com_y)
            cell_center_x_list.append((key[0] + 0.5) * self._spatial_hash.cell_size)
            cell_center_y_list.append((key[1] + 0.5) * self._spatial_hash.cell_size)
        
        n_cells = len(cell_masses_list)
        if n_cells == 0:
            return np.zeros((n, 2))
        
        cell_masses = np.array(cell_masses_list)
        cell_com = np.column_stack([cell_com_x_list, cell_com_y_list])
        cell_center = np.column_stack([cell_center_x_list, cell_center_y_list])
        cell_size = self._spatial_hash.cell_size
        
        body_to_cell = np.full(n, -1, dtype=int)
        for cell_idx in range(n_cells):
            key = cell_idx_to_key[cell_idx]
            for body_idx in self._spatial_hash.cells[key]:
                body_to_cell[body_idx] = cell_idx
        
        dx_center = positions[:, 0, np.newaxis] - cell_center[np.newaxis, :, 0]
        dy_center = positions[:, 1, np.newaxis] - cell_center[np.newaxis, :, 1]
        dist_center = np.sqrt(dx_center ** 2 + dy_center ** 2)
        
        body_cell_idx = np.arange(n_cells)[np.newaxis, :]
        own_cell_mask = (body_cell_idx == body_to_cell[:, np.newaxis])
        
        far_mask = (dist_center > 0) & (cell_size / dist_center < self.theta) & (~own_cell_mask)
        
        far_accel_x = np.zeros(n)
        far_accel_y = np.zeros(n)
        
        for cell_idx in range(n_cells):
            mask = far_mask[:, cell_idx]
            if not np.any(mask):
                continue
            
            m = cell_masses[cell_idx]
            com_x = cell_com[cell_idx, 0]
            com_y = cell_com[cell_idx, 1]
            
            dx = positions[mask, 0] - com_x
            dy = positions[mask, 1] - com_y
            dist_sq = dx ** 2 + dy ** 2 + self.softening ** 2
            inv_dist_cubed = 1.0 / (dist_sq ** 1.5)
            
            far_accel_x[mask] += -self.g * m * dx * inv_dist_cubed
            far_accel_y[mask] += -self.g * m * dy * inv_dist_cubed
        
        nearby_accel_x = np.zeros(n)
        nearby_accel_y = np.zeros(n)
        
        nearby_cell_offsets = [(dx, dy) for dx in range(-2, 3) for dy in range(-2, 3)]
        
        for body_i in range(n):
            pi_x, pi_y = positions[body_i]
            cx = int(pi_x // self._spatial_hash.cell_size)
            cy = int(pi_y // self._spatial_hash.cell_size)
            
            nearby_indices = []
            for dx_off, dy_off in nearby_cell_offsets:
                key = (cx + dx_off, cy + dy_off)
                if key in self._spatial_hash.cells:
                    nearby_indices.extend(self._spatial_hash.cells[key])
            
            if len(nearby_indices) > 0:
                nearby_arr = np.array(nearby_indices)
                mask = nearby_arr != body_i
                nearby = nearby_arr[mask]
                
                if len(nearby) > 0:
                    dx = pi_x - positions[nearby, 0]
                    dy = pi_y - positions[nearby, 1]
                    dist_sq = dx ** 2 + dy ** 2 + self.softening ** 2
                    inv_dist_cubed = 1.0 / (dist_sq ** 1.5)
                    
                    nearby_accel_x[body_i] = -self.g * np.sum(masses[nearby] * dx * inv_dist_cubed)
                    nearby_accel_y[body_i] = -self.g * np.sum(masses[nearby] * dy * inv_dist_cubed)
        
        accelerations = np.column_stack([nearby_accel_x + far_accel_x, nearby_accel_y + far_accel_y])
        return accelerations

    def _compute_accelerations(self, positions: np.ndarray, masses: np.ndarray) -> np.ndarray:
        if self.use_optimization and self.state and self.state.count > self.direct_threshold:
            self._build_spatial_hash()
            return self._compute_accelerations_optimized(positions, masses)
        else:
            return self._compute_accelerations_direct(positions, masses)

    def step(self) -> None:
        if self.state is None:
            return

        effective_dt = self.dt * self.speed

        if self._prev_accel is None:
            self._prev_accel = self._compute_accelerations(self.state.positions, self.state.masses)

        self.state.positions += self.state.velocities * effective_dt + 0.5 * self._prev_accel * effective_dt ** 2
        acc_new = self._compute_accelerations(self.state.positions, self.state.masses)
        self.state.velocities += 0.5 * (self._prev_accel + acc_new) * effective_dt
        self._prev_accel = acc_new

        if self.use_bounds:
            self._enforce_periodic_bounds()

    def _enforce_periodic_bounds(self) -> None:
        if self.state is None:
            return
        self.state.positions = np.mod(self.state.positions + self.bounds, 2 * self.bounds) - self.bounds

    def _enforce_reflective_bounds(self) -> None:
        if self.state is None:
            return

        pos = self.state.positions
        vel = self.state.velocities

        for dim in [0, 1]:
            beyond_max = pos[:, dim] > self.bounds
            beyond_min = pos[:, dim] < -self.bounds

            pos[beyond_max, dim] = 2 * self.bounds - pos[beyond_max, dim]
            pos[beyond_min, dim] = -2 * self.bounds - pos[beyond_min, dim]

            vel[beyond_max | beyond_min, dim] *= -0.99

    def compute_energy(self) -> float:
        if self.state is None:
            return 0.0

        kinetic = 0.5 * np.sum(self.state.masses * np.sum(self.state.velocities ** 2, axis=1))

        positions = self.state.positions
        masses = self.state.masses
        n = len(masses)

        dx = positions[:, 0:1] - positions[:, 0:1].T
        dy = positions[:, 1:2] - positions[:, 1:2].T
        dist_sq = dx ** 2 + dy ** 2 + self.softening ** 2
        dist = np.sqrt(dist_sq)

        potential = -0.5 * self.g * np.sum(masses * (masses / dist).sum(axis=1))

        return kinetic + potential

    def get_coordinates(self) -> np.ndarray:
        if self.state is None:
            return np.array([])
        return self.state.positions.copy()

    def get_masses(self) -> np.ndarray:
        if self.state is None:
            return np.array([])
        return self.state.masses.copy()

    def get_stats(self) -> dict:
        n = self.state.count if self.state else 0
        using_opt = self.use_optimization and n > self.direct_threshold
        return {
            "count": n,
            "use_optimization": using_opt,
            "algorithm": "Spatial Hash" if using_opt else "Direct Sum",
            "speed": self.speed,
            "theta": self.theta,
            "dt": self.dt,
        }

    def reset(self) -> None:
        self.initialize_bodies(self.state.count if self.state else 50)
