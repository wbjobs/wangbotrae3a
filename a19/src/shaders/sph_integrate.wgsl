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

  var pos = particles[i].pos;
  var vel = particles[i].vel;
  let force = particles[i].force.xyz;
  let density = pos.w;

  var newVel = vel.xyz + (force / max(density, 0.001)) * params.deltaTime;
  var newPos = pos.xyz + newVel * params.deltaTime;

  let boundsMin = vec3<f32>(params.boundsMinX, params.boundsMinY, params.boundsMinZ);
  let boundsMax = vec3<f32>(params.boundsMaxX, params.boundsMaxY, params.boundsMaxZ);
  let rest = params.restitution;

  if (newPos.x < boundsMin.x) { newPos.x = boundsMin.x; newVel.x = abs(newVel.x) * rest; }
  if (newPos.x > boundsMax.x) { newPos.x = boundsMax.x; newVel.x = -abs(newVel.x) * rest; }
  if (newPos.y < boundsMin.y) { newPos.y = boundsMin.y; newVel.y = abs(newVel.y) * rest; }
  if (newPos.y > boundsMax.y) { newPos.y = boundsMax.y; newVel.y = -abs(newVel.y) * rest; }
  if (newPos.z < boundsMin.z) { newPos.z = boundsMin.z; newVel.z = abs(newVel.z) * rest; }
  if (newPos.z > boundsMax.z) { newPos.z = boundsMax.z; newVel.z = -abs(newVel.z) * rest; }

  if (params.colliderType == 1u) {
    let colliderPos = vec3<f32>(params.colliderPosX, params.colliderPosY, params.colliderPosZ);
    let diff = newPos - colliderPos;
    let dist = length(diff);
    if (dist < params.colliderSize) {
      let n = normalize(diff);
      newPos = colliderPos + n * params.colliderSize;
      let vDotN = dot(newVel, n);
      if (vDotN < 0.0) {
        newVel = newVel - (1.0 + rest) * vDotN * n;
      }
    }
  }

  if (params.colliderType == 2u) {
    let colliderCenter = vec3<f32>(params.colliderPosX, params.colliderPosY, params.colliderPosZ);
    let halfExt = params.colliderSize;
    let boxMin = colliderCenter - vec3<f32>(halfExt, halfExt, halfExt);
    let boxMax = colliderCenter + vec3<f32>(halfExt, halfExt, halfExt);

    if (newPos.x > boxMin.x && newPos.x < boxMax.x &&
        newPos.y > boxMin.y && newPos.y < boxMax.y &&
        newPos.z > boxMin.z && newPos.z < boxMax.z) {
      let toMin = newPos - boxMin;
      let toMax = boxMax - newPos;
      var minDist = toMin.x;
      var normal = vec3<f32>(-1.0, 0.0, 0.0);
      if (toMax.x < minDist) { minDist = toMax.x; normal = vec3<f32>(1.0, 0.0, 0.0); }
      if (toMin.y < minDist) { minDist = toMin.y; normal = vec3<f32>(0.0, -1.0, 0.0); }
      if (toMax.y < minDist) { minDist = toMax.y; normal = vec3<f32>(0.0, 1.0, 0.0); }
      if (toMin.z < minDist) { minDist = toMin.z; normal = vec3<f32>(0.0, 0.0, -1.0); }
      if (toMax.z < minDist) { minDist = toMax.z; normal = vec3<f32>(0.0, 0.0, 1.0); }

      newPos = newPos + normal * minDist;
      let vDotN = dot(newVel, normal);
      if (vDotN < 0.0) {
        newVel = newVel - (1.0 + rest) * vDotN * normal;
      }
    }
  }

  particles[i].pos = vec4<f32>(newPos, density);
  particles[i].vel = vec4<f32>(newVel, vel.w);
}
