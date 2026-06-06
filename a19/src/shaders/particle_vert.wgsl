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
  @location(1) color: vec3<f32>,
  @location(2) pointCenter: vec2<f32>,
  @location(3) pointRadius: f32,
};

@group(0) @binding(0) var<uniform> renderParams: RenderParams;
@group(0) @binding(1) var<storage, read> vertexData: array<vec4<f32>>;

@vertex
fn main(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
  let particlePos = vertexData[vertexIndex];
  let worldPos = particlePos.xyz;

  let clipPos = renderParams.viewProj * vec4<f32>(worldPos, 1.0);

  let dist = length(renderParams.cameraPos.xyz - worldPos);
  let particleSize = renderParams.fluidColor.w;
  let radius = max(2.0, particleSize * 300.0 / max(dist, 0.1));

  let screenWidth = renderParams.screenInfo.x;
  let screenHeight = renderParams.screenInfo.y;
  let pixelCenter = (clipPos.xy / clipPos.w * 0.5 + 0.5) * vec2<f32>(screenWidth, screenHeight);

  var out: VertexOutput;
  out.position = clipPos;
  out.worldPos = worldPos;
  out.color = renderParams.fluidColor.xyz;
  out.pointCenter = pixelCenter;
  out.pointRadius = radius;
  return out;
}
