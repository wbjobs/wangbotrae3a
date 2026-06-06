@fragment
fn main(
  @location(0) worldPos: vec3<f32>,
  @location(1) color: vec3<f32>,
  @location(2) pointCenter: vec2<f32>,
  @location(3) pointRadius: f32,
  @builtin(position) fragPos: vec4<f32>,
) -> @location(0) vec4<f32> {
  let pixelDist = length(fragPos.xy - pointCenter);
  let r = pointRadius * 0.5;

  if (pixelDist > r) {
    discard;
  }

  let normalizedDist = pixelDist / max(r, 1.0);
  let softEdge = smoothstep(1.0, 0.5, normalizedDist);
  let glow = exp(-normalizedDist * normalizedDist * 4.0) * 0.5;

  let finalColor = color * (1.0 + glow) + vec3<f32>(glow * 0.3);

  return vec4<f32>(finalColor, softEdge * 0.85);
}
