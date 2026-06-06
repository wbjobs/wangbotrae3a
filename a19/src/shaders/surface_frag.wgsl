struct RenderParams {
  viewProj: mat4x4<f32>,
  cameraPos: vec4<f32>,
  lightDir: vec4<f32>,
  fluidColor: vec4<f32>,
  screenInfo: vec4<f32>,
};

@group(0) @binding(0) var<uniform> renderParams: RenderParams;

fn fresnelSchlick(cosTheta: f32, f0: vec3<f32>) -> vec3<f32> {
  return f0 + (1.0 - f0) * pow(1.0 - cosTheta, 5.0);
}

@fragment
fn main(@location(0) worldPos: vec3<f32>, @location(1) worldNormal: vec3<f32>) -> @location(0) vec4<f32> {
  let N = normalize(worldNormal);
  let L = normalize(-renderParams.lightDir.xyz);
  let V = normalize(renderParams.cameraPos.xyz - worldPos);
  let H = normalize(L + V);

  let lightIntensity = renderParams.lightDir.w;
  let baseColor = renderParams.fluidColor.xyz;

  let ambient = 0.15 * baseColor;

  let NdotL = max(dot(N, L), 0.0);
  let diffuse = NdotL * baseColor * lightIntensity;

  let NdotH = max(dot(N, H), 0.0);
  let specular = pow(NdotH, 64.0) * vec3<f32>(1.0) * lightIntensity * 0.6;

  let NdotV = max(dot(N, V), 0.0);
  let f0 = vec3<f32>(0.02);
  let fresnel = fresnelSchlick(NdotV, f0);

  let edgeFactor = 1.0 - NdotV;
  let emissive = pow(edgeFactor, 3.0) * baseColor * 0.4;

  let color = ambient + diffuse + specular + fresnel * 0.3 + emissive;

  return vec4<f32>(color, 0.92);
}
