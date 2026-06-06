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
  let i = gid.x;
  if (i >= params.particleCount) {
    return;
  }

  let h = params.smoothingRadius;
  let h2 = h * h;
  let poly6Coeff = 315.0 / (64.0 * 3.141592653589793 * h * h2 * h2 * h2 * h2);

  let pi = particles[i].pos.xyz;
  var density = 0.0;

  let cx = u32(clamp(i32(floor((pi.x - params.boundsMinX) / h)), 0, i32(params.gridDimX) - 1));
  let cy = u32(clamp(i32(floor((pi.y - params.boundsMinY) / h)), 0, i32(params.gridDimY) - 1));
  let cz = u32(clamp(i32(floor((pi.z - params.boundsMinZ) / h)), 0, i32(params.gridDimZ) - 1));

  for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
      for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
        let nx = i32(cx) + dx;
        let ny = i32(cy) + dy;
        let nz = i32(cz) + dz;
        if (nx < 0 || nx >= i32(params.gridDimX) ||
            ny < 0 || ny >= i32(params.gridDimY) ||
            nz < 0 || nz >= i32(params.gridDimZ)) {
          continue;
        }

        let neighborCell = u32(nz) * params.gridDimY * params.gridDimX
                         + u32(ny) * params.gridDimX
                         + u32(nx);
        let count = atomicLoad(&cellCounts[neighborCell]);

        for (var s: u32 = 0u; s < count; s = s + 1u) {
          if (s >= params.maxParticlesPerCell) { break; }
          let j = cellParticles[neighborCell * params.maxParticlesPerCell + s];
          let r = pi - particles[j].pos.xyz;
          let rLen2 = dot(r, r);
          if (rLen2 < h2) {
            let diff = h2 - rLen2;
            density = density + poly6Coeff * diff * diff * diff;
          }
        }
      }
    }
  }

  particles[i].pos.w = density;
}
