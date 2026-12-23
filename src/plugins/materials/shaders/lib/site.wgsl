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
  // 1 单位 = 1 米，U 顺着木纹、管子、生长的方向。
  uv: vec2f,
  uvDx: vec2f,
  uvDy: vec2f,
  // 一个像素盖住多少米。
  footprint: f32,
  // 每个实例不同的错位，同一个模型摆几处花纹也不重样。
  shift: vec2f,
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
  site.up = localUpOf(input, site.normal);
  site.uv = input.uv;
  site.uvDx = dpdx(input.uv);
  site.uvDy = dpdy(input.uv);
  site.footprint = input.footprint;
  site.shift = fract(input.seed * vec2f(7.31, 13.77));
  site.convex = saturate(masks.r * 2.0 - 1.0);
  site.concave = saturate(1.0 - masks.r * 2.0);
  site.openness = masks.g;
  site.part = masks.b;
  site.near = masks.a;
  return site;
}

// 世界的上方向换到物体空间。引擎还没给，从同一个像素在两个空间里的三根轴反推：
// 上方向在世界空间拆成两根屏幕导数加法线，再用物体空间的对应三根拼回去。
fn localUpOf(input: SurfaceInput, localNormal: vec3f) -> vec3f {
  let up = vec3f(0.0, 1.0, 0.0);
  let dx = dpdx(input.worldPosition);
  let dy = dpdy(input.worldPosition);
  let localDx = dpdx(input.localPosition);
  let localDy = dpdy(input.localPosition);
  let determinant = dot(cross(dx, dy), input.normal);
  if (abs(determinant) < 1e-12) {
    return up;
  }
  let weights = vec3f(dot(cross(dy, input.normal), up), dot(cross(input.normal, dx), up), dot(cross(dx, dy), up)) / determinant;
  return normalize(localDx * weights.x + localDy * weights.y + localNormal * weights.z + vec3f(0.0, 1e-6, 0.0));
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
  let tangent = normalize(input.tangent.xyz);
  let bitangent = cross(input.normal, tangent) * input.tangent.w;
  return normalize(vec3f(
    dot(input.viewDirection, tangent),
    dot(input.viewDirection, bitangent),
    max(dot(input.viewDirection, input.normal), 0.05),
  ));
}
