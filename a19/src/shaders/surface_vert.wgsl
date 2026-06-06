struct RenderParams {
  viewProj: mat4x4<f32>,
  cameraPos: vec4<f32>,
  lightDir: vec4<f32>,
  fluidColor: vec4<f32>,
  screenInfo: vec4<f32>,
};

struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) worldPos: vec3<f32>,
  @location(1) worldNormal: vec3<f32>,
};

@group(0) @binding(0) var<uniform> renderParams: RenderParams;
@group(0) @binding(1) var<storage, read> vertexData: array<vec4<f32>>;

@vertex
fn main(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
  let posData = vertexData[vertexIndex * 2u];
  let normalData = vertexData[vertexIndex * 2u + 1u];

  let worldPos = posData.xyz;
  let worldNormal = normalize(normalData.xyz);

  var out: VertexOutput;
  out.position = renderParams.viewProj * vec4<f32>(worldPos, 1.0);
  out.worldPos = worldPos;
  out.worldNormal = worldNormal;
  return out;
}
