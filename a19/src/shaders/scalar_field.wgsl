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

@group(0) @binding(0) var<storage, read> particles: array<Particle>;
@group(0) @binding(1) var<uniform> params: SimParams;
@group(0) @binding(2) var<storage, read_write> scalarField: array<f32>;

@compute @workgroup_size(8, 8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let gridRes = params.gridResolution;
  if (gid.x >= gridRes || gid.y >= gridRes || gid.z >= gridRes) {
    return;
  }

  let voxelIdx = gid.z * gridRes * gridRes + gid.y * gridRes + gid.x;

  let boundsMin = vec3<f32>(params.boundsMinX, params.boundsMinY, params.boundsMinZ);
  let boundsMax = vec3<f32>(params.boundsMaxX, params.boundsMaxY, params.boundsMaxZ);
  let cellSize = (boundsMax - boundsMin) / f32(gridRes);
  let voxelCenter = boundsMin + (vec3<f32>(f32(gid.x), f32(gid.y), f32(gid.z)) + 0.5) * cellSize;

  let h = params.smoothingRadius;
  let h2 = h * h;
  let invTwoH2 = 1.0 / (2.0 * h2);
  var phi = 0.0;

  for (var p: u32 = 0u; p < params.particleCount; p = p + 1u) {
    let diff = voxelCenter - particles[p].pos.xyz;
    let dist2 = dot(diff, diff);
    phi = phi + exp(-dist2 * invTwoH2);
  }

  scalarField[voxelIdx] = phi;
}
