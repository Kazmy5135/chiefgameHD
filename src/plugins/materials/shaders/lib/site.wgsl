// 「现场」：这个像素在物体上的位置、朝向，以及模型顶点色带来的信息。
// 引擎的 SurfaceInput 只在这里读，图案和层都只认 Site。
#include "engine/shaders/surface.wgsl"

struct Site {
  // 物体空间，米。蒙皮网格是绑定姿态，花纹才不会随动作游走。
  position: vec3f,
  positionDx: vec3f,
  positionDy: vec3f,
  normal: vec3f,
  up: vec3f,
  // 1 单位 = 1 米，V 顺着生长、流水的方向。
  uv: vec2f,
  uvDx: vec2f,
  uvDy: vec2f,
  // 一个像素盖住多少米。
  footprint: f32,
  // 以下来自顶点色，约定见 content/materials/README.md。
  convex: f32,
  concave: f32,
  openness: f32,
  part: f32,
  near: f32,
}

// 模型没烘顶点色时引擎给全白，按约定当成中性值。
const NEUTRAL_MASKS = vec4f(0.5, 1.0, 0.0, 0.0);

fn siteOf(input: SurfaceInput) -> Site {
  let unbaked = all(input.color > vec4f(0.98));
  let masks = select(saturate(input.color), NEUTRAL_MASKS, unbaked);

  var site: Site;
  site.position = input.localPosition;
  site.positionDx = dpdx(input.localPosition);
  site.positionDy = dpdy(input.localPosition);
  site.normal = normalize(input.localNormal);
  site.up = input.localUp;
  site.uv = input.uv;
  site.uvDx = dpdx(input.uv);
  site.uvDy = dpdy(input.uv);
  site.footprint = input.footprint;
  site.convex = saturate(masks.r * 2.0 - 1.0);
  site.concave = saturate(1.0 - masks.r * 2.0);
  site.openness = masks.g;
  site.part = masks.b;
  site.near = masks.a;
  return site;
}

// 1 朝天，0 竖直，-1 朝下。
fn facingUp(site: Site) -> f32 {
  return dot(site.normal, site.up);
}

// 竖直的面 1，平躺的面 0：水只在有坡度的地方往下淌。
fn steepness(site: Site) -> f32 {
  let facing = facingUp(site);
  return smoothstep(0.15, 0.6, sqrt(max(0.0, 1.0 - facing * facing)));
}

// 视线在切线空间的方向，z 朝外。玻璃和眼珠算里面的东西往哪偏时用。
fn tangentView(input: SurfaceInput) -> vec3f {
  let bitangent = cross(input.normal, input.tangent.xyz) * input.tangent.w;
  return normalize(vec3f(
    dot(input.viewDirection, input.tangent.xyz),
    dot(input.viewDirection, bitangent),
    max(dot(input.viewDirection, input.normal), 0.05),
  ));
}
