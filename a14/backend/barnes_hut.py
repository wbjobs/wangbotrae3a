import numpy as np
from numba import njit, prange


@njit(parallel=True, fastmath=True)
def update_velocities_numba(velocities, accelerations, dt, max_velocity):
    n = velocities.shape[0]
    for i in prange(n):
        velocities[i, 0] += 0.5 * accelerations[i, 0] * dt
        velocities[i, 1] += 0.5 * accelerations[i, 1] * dt
        velocities[i, 2] += 0.5 * accelerations[i, 2] * dt

        vx = velocities[i, 0]
        vy = velocities[i, 1]
        vz = velocities[i, 2]
        vm = vx * vx + vy * vy + vz * vz
        if vm > max_velocity * max_velocity:
            scale = max_velocity / np.sqrt(vm)
            velocities[i, 0] *= scale
            velocities[i, 1] *= scale
            velocities[i, 2] *= scale


@njit(parallel=True, fastmath=True)
def update_positions_numba(positions, velocities, dt):
    n = positions.shape[0]
    for i in prange(n):
        positions[i, 0] += velocities[i, 0] * dt
        positions[i, 1] += velocities[i, 1] * dt
        positions[i, 2] += velocities[i, 2] * dt


@njit(fastmath=True)
def enforce_boundaries_numba(positions, velocities, boundary_radius):
    n = positions.shape[0]
    br2 = boundary_radius * boundary_radius
    for i in range(n):
        px = positions[i, 0]
        py = positions[i, 1]
        pz = positions[i, 2]
        pm2 = px * px + py * py + pz * pz
        if pm2 > br2:
            pm = np.sqrt(pm2)
            nx = px / pm
            ny = py / pm
            nz = pz / pm
            positions[i, 0] = nx * boundary_radius * 0.95
            positions[i, 1] = ny * boundary_radius * 0.95
            positions[i, 2] = nz * boundary_radius * 0.95

            vx = velocities[i, 0]
            vy = velocities[i, 1]
            vz = velocities[i, 2]
            dot = vx * nx + vy * ny + vz * nz
            velocities[i, 0] = (vx - 2.0 * dot * nx) * 0.3
            velocities[i, 1] = (vy - 2.0 * dot * ny) * 0.3
            velocities[i, 2] = (vz - 2.0 * dot * nz) * 0.3


@njit(fastmath=True)
def apply_damping_numba(velocities, damping):
    n = velocities.shape[0]
    factor = 1.0 - damping
    for i in range(n):
        velocities[i, 0] *= factor
        velocities[i, 1] *= factor
        velocities[i, 2] *= factor


@njit(fastmath=True)
def cap_accelerations_numba(accelerations, max_acc):
    n = accelerations.shape[0]
    max_acc2 = max_acc * max_acc
    for i in range(n):
        ax = accelerations[i, 0]
        ay = accelerations[i, 1]
        az = accelerations[i, 2]
        am2 = ax * ax + ay * ay + az * az
        if am2 > max_acc2:
            scale = max_acc / np.sqrt(am2)
            accelerations[i, 0] *= scale
            accelerations[i, 1] *= scale
            accelerations[i, 2] *= scale


@njit(fastmath=True)
def nan_to_num_numba(arr):
    n = arr.shape[0]
    for i in range(n):
        for d in range(3):
            v = arr[i, d]
            if v != v or v > 1e100 or v < -1e100:
                arr[i, d] = 0.0


@njit(parallel=True, fastmath=True)
def compute_kinetic_energy_numba(velocities, masses):
    n = velocities.shape[0]
    total = 0.0
    for i in prange(n):
        vx = velocities[i, 0]
        vy = velocities[i, 1]
        vz = velocities[i, 2]
        total += 0.5 * masses[i] * (vx * vx + vy * vy + vz * vz)
    return total


@njit(parallel=True, fastmath=True)
def compute_per_particle_ke_numba(velocities, masses):
    n = velocities.shape[0]
    ke = np.empty(n, dtype=np.float64)
    for i in prange(n):
        vx = velocities[i, 0]
        vy = velocities[i, 1]
        vz = velocities[i, 2]
        ke[i] = 0.5 * masses[i] * (vx * vx + vy * vy + vz * vz)
    return ke


@njit(fastmath=True)
def detect_collision_indices_numba(ke_per_particle, threshold_multiplier, max_collisions):
    n = ke_per_particle.shape[0]
    if n == 0:
        return np.empty(0, dtype=np.int32)

    mean_ke = 0.0
    for i in range(n):
        mean_ke += ke_per_particle[i]
    mean_ke /= n

    if mean_ke < 1e-30:
        return np.empty(0, dtype=np.int32)

    threshold = mean_ke * threshold_multiplier
    count = 0
    for i in range(n):
        if ke_per_particle[i] > threshold:
            count += 1

    if count == 0:
        return np.empty(0, dtype=np.int32)

    count = min(count, max_collisions)
    result = np.empty(count, dtype=np.int32)

    paired = np.empty(n, dtype=np.float64)
    for i in range(n):
        paired[i] = -ke_per_particle[i]
    idx_sorted = np.argsort(paired)

    for j in range(count):
        result[j] = idx_sorted[j]

    return result


class OctreeNode:
    __slots__ = ['center', 'size', 'mass', 'com', 'body_idx', 'children']

    def __init__(self, center, size):
        self.center = center
        self.size = size
        self.mass = 0.0
        self.com = np.zeros(3, dtype=np.float64)
        self.body_idx = -1
        self.children = [None, None, None, None, None, None, None, None]

    @property
    def is_leaf(self):
        return self.children[0] is None and self.children[1] is None and \
               self.children[2] is None and self.children[3] is None and \
               self.children[4] is None and self.children[5] is None and \
               self.children[6] is None and self.children[7] is None

    @property
    def is_empty(self):
        return self.mass == 0.0

    def insert(self, pos, mass, idx):
        if self.is_empty:
            self.mass = mass
            self.com[0] = pos[0]
            self.com[1] = pos[1]
            self.com[2] = pos[2]
            self.body_idx = idx
            return

        if self.is_leaf:
            old_mass = self.mass
            old_com = self.com.copy()
            old_idx = self.body_idx
            self.body_idx = -1

            old_oct = 0
            if old_com[0] >= self.center[0]: old_oct |= 1
            if old_com[1] >= self.center[1]: old_oct |= 2
            if old_com[2] >= self.center[2]: old_oct |= 4

            if self.children[old_oct] is None:
                half = self.size * 0.25
                c = np.empty(3, dtype=np.float64)
                c[0] = self.center[0] + half * (1 if old_oct & 1 else -1)
                c[1] = self.center[1] + half * (1 if old_oct & 2 else -1)
                c[2] = self.center[2] + half * (1 if old_oct & 4 else -1)
                self.children[old_oct] = OctreeNode(c, self.size * 0.5)
            self.children[old_oct].insert(old_com, old_mass, old_idx)

            new_oct = 0
            if pos[0] >= self.center[0]: new_oct |= 1
            if pos[1] >= self.center[1]: new_oct |= 2
            if pos[2] >= self.center[2]: new_oct |= 4

            if self.children[new_oct] is None:
                half = self.size * 0.25
                c = np.empty(3, dtype=np.float64)
                c[0] = self.center[0] + half * (1 if new_oct & 1 else -1)
                c[1] = self.center[1] + half * (1 if new_oct & 2 else -1)
                c[2] = self.center[2] + half * (1 if new_oct & 4 else -1)
                self.children[new_oct] = OctreeNode(c, self.size * 0.5)
            self.children[new_oct].insert(pos, mass, idx)

            self.mass = old_mass + mass
            self.com[0] = (old_com[0] * old_mass + pos[0] * mass) / self.mass
            self.com[1] = (old_com[1] * old_mass + pos[1] * mass) / self.mass
            self.com[2] = (old_com[2] * old_mass + pos[2] * mass) / self.mass
        else:
            new_oct = 0
            if pos[0] >= self.center[0]: new_oct |= 1
            if pos[1] >= self.center[1]: new_oct |= 2
            if pos[2] >= self.center[2]: new_oct |= 4

            if self.children[new_oct] is None:
                half = self.size * 0.25
                c = np.empty(3, dtype=np.float64)
                c[0] = self.center[0] + half * (1 if new_oct & 1 else -1)
                c[1] = self.center[1] + half * (1 if new_oct & 2 else -1)
                c[2] = self.center[2] + half * (1 if new_oct & 4 else -1)
                self.children[new_oct] = OctreeNode(c, self.size * 0.5)
            self.children[new_oct].insert(pos, mass, idx)

            old_mass = self.mass
            total_mass = old_mass + mass
            self.com[0] = (self.com[0] * old_mass + pos[0] * mass) / total_mass
            self.com[1] = (self.com[1] * old_mass + pos[1] * mass) / total_mass
            self.com[2] = (self.com[2] * old_mass + pos[2] * mass) / total_mass
            self.mass = total_mass


class BarnesHutSim:
    def __init__(self, n_particles=5000, G=1.0, softening=2.0, theta=0.5, dt=0.01,
                 max_velocity=50.0, boundary_radius=300.0, damping=0.002,
                 max_acceleration=200.0):
        self.G = G
        self.softening = softening
        self.theta = theta
        self.dt = dt
        self.n_particles = n_particles
        self.max_velocity = max_velocity
        self.boundary_radius = boundary_radius
        self.damping = damping
        self.max_acceleration = max_acceleration
        self.positions = None
        self.velocities = None
        self.masses = None
        self.accelerations = None
        self._force_stack = [None] * 256
        self._init_particles(n_particles)

    def _init_particles(self, n):
        self.n_particles = n
        phi = np.random.uniform(0, 2 * np.pi, n)
        costheta = np.random.uniform(-1, 1, n)
        r = np.random.uniform(0, 50, n) ** (1.0 / 3.0) * 5

        sintheta = np.sqrt(1 - costheta ** 2)
        self.positions = np.zeros((n, 3), dtype=np.float64)
        self.positions[:, 0] = r * sintheta * np.cos(phi)
        self.positions[:, 1] = r * sintheta * np.sin(phi)
        self.positions[:, 2] = r * costheta

        self.masses = np.ones(n, dtype=np.float64)

        center = np.mean(self.positions, axis=0)
        self.positions -= center

        self.velocities = np.random.randn(n, 3) * 0.2

        r_vec = self.positions.copy()
        r_mag = np.sqrt(np.sum(r_vec ** 2, axis=1, keepdims=True)) + self.softening
        total_mass = np.sum(self.masses)
        v_circ = np.sqrt(self.G * total_mass / r_mag.flatten())
        direction = np.cross(r_vec, np.array([0.0, 0.0, 1.0]))
        dir_mag = np.sqrt(np.sum(direction ** 2, axis=1, keepdims=True)) + 1e-10
        direction /= dir_mag
        self.velocities += direction * (v_circ[:, None] * 0.2)

        self.accelerations = np.zeros((n, 3), dtype=np.float64)

    def reset_particles(self, n):
        self._init_particles(n)

    def _build_tree(self):
        if self.positions.shape[0] == 0:
            return None
        min_pos = np.min(self.positions, axis=0)
        max_pos = np.max(self.positions, axis=0)
        center = (min_pos + max_pos) * 0.5
        size = np.max(max_pos - min_pos) * 1.1
        if size < 1e-10:
            size = 1.0

        root = OctreeNode(center=center, size=size)
        for i in range(self.n_particles):
            root.insert(self.positions[i], self.masses[i], i)
        return root

    def _compute_force_iterative(self, pos, root, skip_idx):
        G = self.G
        softening2 = self.softening * self.softening
        theta = self.theta
        eps = 1e-30

        fx = 0.0
        fy = 0.0
        fz = 0.0

        stack = self._force_stack
        sp = 0
        stack[sp] = root
        sp += 1

        while sp > 0:
            sp -= 1
            node = stack[sp]
            if node is None:
                continue

            is_empty = node.mass == 0.0
            if is_empty:
                continue

            is_leaf = node.body_idx >= 0
            if is_leaf and node.body_idx == skip_idx:
                continue

            dx = node.com[0] - pos[0]
            dy = node.com[1] - pos[1]
            dz = node.com[2] - pos[2]
            dist_sq = dx * dx + dy * dy + dz * dz + softening2
            dist = np.sqrt(dist_sq)

            if is_leaf or (node.size < theta * dist):
                inv_dist_cubed = 1.0 / (dist_sq * dist + eps)
                fm = G * node.mass * inv_dist_cubed
                fx += fm * dx
                fy += fm * dy
                fz += fm * dz
            else:
                for child in node.children:
                    if child is not None:
                        stack[sp] = child
                        sp += 1

        return fx, fy, fz

    def compute_accelerations(self):
        root = self._build_tree()
        if root is None:
            return

        acc = self.accelerations
        pos = self.positions
        for i in range(self.n_particles):
            fx, fy, fz = self._compute_force_iterative(pos[i], root, i)
            acc[i, 0] = fx
            acc[i, 1] = fy
            acc[i, 2] = fz

        cap_accelerations_numba(acc, self.max_acceleration)
        nan_to_num_numba(acc)

    def _compute_potential_iterative(self, pos, root, skip_idx):
        G = self.G
        softening2 = self.softening * self.softening
        theta = self.theta
        eps = 1e-30

        pe = 0.0

        stack = self._force_stack
        sp = 0
        stack[sp] = root
        sp += 1

        while sp > 0:
            sp -= 1
            node = stack[sp]
            if node is None:
                continue

            if node.mass == 0.0:
                continue

            is_leaf = node.body_idx >= 0
            if is_leaf and node.body_idx == skip_idx:
                continue

            dx = node.com[0] - pos[0]
            dy = node.com[1] - pos[1]
            dz = node.com[2] - pos[2]
            dist = np.sqrt(dx * dx + dy * dy + dz * dz + softening2)

            if is_leaf or (node.size < theta * dist):
                pe -= G * node.mass / (dist + eps)
            else:
                for child in node.children:
                    if child is not None:
                        stack[sp] = child
                        sp += 1

        return pe

    def compute_potential_energy(self):
        root = self._build_tree()
        if root is None:
            return 0.0

        pe = 0.0
        pos = self.positions
        for i in range(self.n_particles):
            pe += self._compute_potential_iterative(pos[i], root, i)
        return pe * 0.5

    def compute_energies(self):
        ke = compute_kinetic_energy_numba(self.velocities, self.masses)
        pe = self.compute_potential_energy()
        return ke, pe

    def detect_collisions(self, threshold_multiplier=5.0, max_collisions=50):
        ke_per_particle = compute_per_particle_ke_numba(self.velocities, self.masses)
        return detect_collision_indices_numba(ke_per_particle, threshold_multiplier, max_collisions)

    def step(self):
        update_velocities_numba(self.velocities, self.accelerations, self.dt, self.max_velocity)
        update_positions_numba(self.positions, self.velocities, self.dt)
        self.compute_accelerations()
        update_velocities_numba(self.velocities, self.accelerations, self.dt, self.max_velocity)
        apply_damping_numba(self.velocities, self.damping)
        enforce_boundaries_numba(self.positions, self.velocities, self.boundary_radius)
        nan_to_num_numba(self.positions)
        nan_to_num_numba(self.velocities)
        nan_to_num_numba(self.accelerations)

    def get_state(self):
        return self.positions.copy()
