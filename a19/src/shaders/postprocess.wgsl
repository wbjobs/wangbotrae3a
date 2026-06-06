struct RenderParams {
  viewProj: mat4x4<f32>,
  cameraPos: vec4<f32>,
  lightDir: vec4<f32>,
  fluidColor: vec4<f32>,
  screenInfo: vec4<f32>,
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@group(0) @binding(0) var sceneTexture: texture_2d<f32>;
@group(0) @binding(1) var<uniform> renderParams: RenderParams;
@group(1) @binding(0) var texSampler: sampler;

fn acesToneMap(x: vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

@vertex
fn vertMain(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0)
  );
  var uvs = array<vec2<f32>, 3>(
    vec2<f32>(0.0, 1.0),
    vec2<f32>(2.0, 1.0),
    vec2<f32>(0.0, -1.0)
  );

  var out: VertexOutput;
  out.position = vec4<f32>(positions[vertexIndex], 0.0, 1.0);
  out.uv = uvs[vertexIndex];
  return out;
}

@fragment
fn fragMain(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let texSize = vec2<f32>(textureDimensions(sceneTexture));
  let texelSize = 1.0 / texSize;

  var color = textureSample(sceneTexture, texSampler, uv).xyz;

  var bloom = vec3<f32>(0.0);
  var offsets = array<vec2<f32>, 13>(
    vec2<f32>( 0.0,  0.0),
    vec2<f32>(-1.0,  0.0),
    vec2<f32>( 1.0,  0.0),
    vec2<f32>( 0.0, -1.0),
    vec2<f32>( 0.0,  1.0),
    vec2<f32>(-2.0,  0.0),
    vec2<f32>( 2.0,  0.0),
    vec2<f32>( 0.0, -2.0),
    vec2<f32>( 0.0,  2.0),
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 1.0,  1.0),
  );
  var weights = array<f32, 13>(
    0.196482, 0.117668, 0.117668, 0.117668, 0.117668,
    0.064419, 0.064419, 0.064419, 0.064419,
    0.048992, 0.048992, 0.048992, 0.048992,
  );

  for (var i: i32 = 0; i < 13; i = i + 1) {
    let sampleColor = textureSample(sceneTexture, texSampler, uv + offsets[i] * texelSize * 2.0).xyz;
    let bright = max(sampleColor - vec3<f32>(0.8), vec3<f32>(0.0));
    bloom = bloom + bright * weights[i];
  }

  color = color + bloom * 0.5;

  color = acesToneMap(color);

  color = pow(color, vec3<f32>(1.0 / 2.2));

  return vec4<f32>(color, 1.0);
}
