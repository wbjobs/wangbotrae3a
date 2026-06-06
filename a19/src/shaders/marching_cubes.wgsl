struct VertexOutput {
  pos: vec4<f32>,
  normal: vec4<f32>,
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

@group(0) @binding(0) var<storage, read> scalarField: array<f32>;
@group(0) @binding(1) var<uniform> params: SimParams;
@group(0) @binding(2) var<storage, read_write> triangles: array<VertexOutput>;
@group(0) @binding(3) var<storage, read> edgeTable: array<u32>;
@group(0) @binding(4) var<storage, read> triTable: array<i32>;
@group(0) @binding(5) var<storage, read_write> indirectArgs: array<atomic<u32>>;

fn cornerOffset(corner: i32) -> vec3<i32> {
  let x = (corner & 1);
  let y = ((corner >> 1) & 1);
  let z = ((corner >> 2) & 1);
  return vec3<i32>(x, y, z);
}

fn getEdgeEndpoints(edge: i32) -> vec2<i32> {
  switch edge {
    case 0: { return vec2<i32>(0, 1); }
    case 1: { return vec2<i32>(1, 2); }
    case 2: { return vec2<i32>(2, 3); }
    case 3: { return vec2<i32>(3, 0); }
    case 4: { return vec2<i32>(4, 5); }
    case 5: { return vec2<i32>(5, 6); }
    case 6: { return vec2<i32>(6, 7); }
    case 7: { return vec2<i32>(7, 4); }
    case 8: { return vec2<i32>(0, 4); }
    case 9: { return vec2<i32>(1, 5); }
    case 10: { return vec2<i32>(2, 6); }
    case 11: { return vec2<i32>(3, 7); }
    default: { return vec2<i32>(0, 0); }
  }
}

fn sampleField(x: i32, y: i32, z: i32, gridRes: u32) -> f32 {
  if (x < 0 || x >= i32(gridRes) || y < 0 || y >= i32(gridRes) || z < 0 || z >= i32(gridRes)) {
    return 0.0;
  }
  return scalarField[u32(z) * gridRes * gridRes + u32(y) * gridRes + u32(x)];
}

fn computeGradient(worldPos: vec3<f32>, gridRes: u32, boundsMin: vec3<f32>, cellSize: vec3<f32>) -> vec3<f32> {
  let gridPos = (worldPos - boundsMin) / cellSize;
  let gx = i32(round(gridPos.x));
  let gy = i32(round(gridPos.y));
  let gz = i32(round(gridPos.z));

  let dx = sampleField(gx + 1, gy, gz, gridRes) - sampleField(gx - 1, gy, gz, gridRes);
  let dy = sampleField(gx, gy + 1, gz, gridRes) - sampleField(gx, gy - 1, gridRes);
  let dz = sampleField(gx, gy, gz + 1, gridRes) - sampleField(gx, gy, gz - 1, gridRes);

  return -normalize(vec3<f32>(dx, dy, dz) + vec3<f32>(0.000001));
}

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let voxelIdx = gid.x;
  let gridRes = params.gridResolution;
  let resMinusOne = gridRes - 1u;
  let totalVoxels = resMinusOne * resMinusOne * resMinusOne;
  if (voxelIdx >= totalVoxels) {
    return;
  }

  let iz = voxelIdx / (resMinusOne * resMinusOne);
  let remainder = voxelIdx - iz * resMinusOne * resMinusOne;
  let iy = remainder / resMinusOne;
  let ix = remainder - iy * resMinusOne;

  let vx = i32(ix);
  let vy = i32(iy);
  let vz = i32(iz);

  let boundsMin = vec3<f32>(params.boundsMinX, params.boundsMinY, params.boundsMinZ);
  let boundsMax = vec3<f32>(params.boundsMaxX, params.boundsMaxY, params.boundsMaxZ);
  let cellSize = (boundsMax - boundsMin) / f32(gridRes);

  var cornerValues: array<f32, 8>;
  for (var c: i32 = 0; c < 8; c = c + 1) {
    let offset = cornerOffset(c);
    let fieldIdx = u32(vz + offset.z) * gridRes * gridRes
                 + u32(vy + offset.y) * gridRes
                 + u32(vx + offset.x);
    cornerValues[c] = scalarField[fieldIdx];
  }

  let threshold = 1.0;
  var cubeIndex: u32 = 0u;
  for (var c: i32 = 0; c < 8; c = c + 1) {
    if (cornerValues[c] >= threshold) {
      cubeIndex = cubeIndex | (1u << u32(c));
    }
  }

  if (edgeTable[cubeIndex] == 0u) {
    return;
  }

  var edgeVertices: array<vec3<f32>, 12>;
  for (var e: i32 = 0; e < 12; e = e + 1) {
    if ((edgeTable[cubeIndex] & (1u << u32(e))) == 0u) {
      continue;
    }
    let endpoints = getEdgeEndpoints(e);
    let c0 = endpoints.x;
    let c1 = endpoints.y;
    let v0 = cornerValues[c0];
    let v1 = cornerValues[c1];
    let t = clamp((threshold - v0) / (v1 - v0 + 0.000001), 0.0, 1.0);
    let off0 = cornerOffset(c0);
    let off1 = cornerOffset(c1);
    let pos0 = boundsMin + vec3<f32>(f32(vx + off0.x), f32(vy + off0.y), f32(vz + off0.z)) * cellSize;
    let pos1 = boundsMin + vec3<f32>(f32(vx + off1.x), f32(vy + off1.y), f32(vz + off1.z)) * cellSize;
    edgeVertices[e] = mix(pos0, pos1, t);
  }

  for (var t: i32 = 0; t < 5; t = t + 1) {
    let e0 = triTable[i32(cubeIndex) * 16 + t * 3];
    let e1 = triTable[i32(cubeIndex) * 16 + t * 3 + 1];
    let e2 = triTable[i32(cubeIndex) * 16 + t * 3 + 2];
    if (e0 < 0) { break; }

    let p0 = edgeVertices[e0];
    let p1 = edgeVertices[e1];
    let p2 = edgeVertices[e2];

    let n0 = computeGradient(p0, gridRes, boundsMin, cellSize);
    let n1 = computeGradient(p1, gridRes, boundsMin, cellSize);
    let n2 = computeGradient(p2, gridRes, boundsMin, cellSize);

    let vi0 = atomicAdd(&indirectArgs[0], 1u);
    triangles[vi0] = VertexOutput(vec4<f32>(p0, 1.0), vec4<f32>(n0, 0.0));

    let vi1 = atomicAdd(&indirectArgs[0], 1u);
    triangles[vi1] = VertexOutput(vec4<f32>(p1, 1.0), vec4<f32>(n1, 0.0));

    let vi2 = atomicAdd(&indirectArgs[0], 1u);
    triangles[vi2] = VertexOutput(vec4<f32>(p2, 1.0), vec4<f32>(n2, 0.0));
  }
}
