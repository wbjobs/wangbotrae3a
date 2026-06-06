struct Particle {
  pos: vec4<f32>,
  vel: vec4<f32>,
  force: vec4<f32>,
};

struct SimParams {
  particleCount: u32,
  deltaTime: f32,
  smoothingRadius: f32,
  restDensity: f32,
  stiffness: f32,
  viscosity: f32,
  surfaceTension: f32,
  surfaceThreshold: f32,
  gravityX: f32,
  gravityY: f32,
  gravityZ: f32,
  gridResolution: u32,
  gridDimX: u32,
  gridDimY: u32,
  gridDimZ: u32,
  maxParticlesPerCell: u32,
  boundsMinX: f32,
  boundsMinY: f32,
  boundsMinZ: f32,
  _pad1: f32,
  boundsMaxX: f32,
  boundsMaxY: f32,
  boundsMaxZ: f32,
  _pad2: f32,
  colliderPosX: f32,
  colliderPosY: f32,
  colliderPosZ: f32,
  colliderSize: f32,
  colliderType: u32,
  restitution: f32,
  _pad3: u32,
  _pad4: u32,
};

@group(0) @binding(0) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(1) var<uniform> params: SimParams;
@group(0) @binding(2) var<storage, read_write> cellCounts: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> cellParticles: array<u32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  let totalCells = params.gridDimX * params.gridDimY * params.gridDimZ;
  if (idx >= totalCells) {
    return;
  }
  atomicStore(&cellCounts[idx], 0u);
}

@compute @workgroup_size(256)
fn assignMain(@builtin(global_invocation_id) gid: vec3<u32>) {
  let i = gid.x;
  if (i >= params.particleCount) {
    return;
  }

  let pos = particles[i].pos.xyz;
  let h = params.smoothingRadius;

  let cx = u32(clamp(i32(floor((pos.x - params.boundsMinX) / h)), 0, i32(params.gridDimX) - 1));
  let cy = u32(clamp(i32(floor((pos.y - params.boundsMinY) / h)), 0, i32(params.gridDimY) - 1));
  let cz = u32(clamp(i32(floor((pos.z - params.boundsMinZ) / h)), 0, i32(params.gridDimZ) - 1));

  let cellIdx = cz * params.gridDimY * params.gridDimX + cy * params.gridDimX + cx;
  let slot = atomicAdd(&cellCounts[cellIdx], 1u);

  if (slot < params.maxParticlesPerCell) {
    cellParticles[cellIdx * params.maxParticlesPerCell + slot] = i;
  }
}
