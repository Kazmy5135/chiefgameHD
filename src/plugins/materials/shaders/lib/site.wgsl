// 「现场」：这个像素在物体上的位置、朝向，以及模型带来的遮罩。
// 引擎的 SurfaceInput 和模型的烘焙数据只在这里读，图案和层都只认 Site。
#include "engine/shaders/surface.wgsl"
#include "plugins/materials/shaders/lib/bake.wgsl"

struct Site {
  // 物体空间，米。蒙皮网格是绑定姿态，花纹才不会随动作游走。
  position: vec3f,
  positionDx: vec3f,
  positionDy: vec3f,
  // 模型的大面朝哪，物体空间，已含烘焙的法线：低模是硬边，不含的话花纹会沿面片接缝切断。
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
  // 世界空间，已含烘焙的法线贴图。
  worldNormal: vec3f,
  alongU: vec3f,
  alongV: vec3f,
  // 以下是遮罩，约定见 content/materials/README.md。
  convex: f32,
  concave: f32,
  openness: f32,
  part: f32,
  near: f32,
  // 每块料一个随机数、离水线多近。木头、石头把它们存在「部位」「邻近」里，用到的材质要把那两项清零。
  piece: f32,
  waterline: f32,
}

fn siteOf(input: SurfaceInput) -> Site {
  var site: Site;
  site.position = input.localPosition;
  site.positionDx = dpdx(input.localPosition);
  site.positionDy = dpdy(input.localPosition);
  site.uv = input.uv;
  site.uvDx = dpdx(input.uv);
  site.uvDy = dpdy(input.uv);
  site.up = input.localUp;
  site.footprint = input.footprint;
  site.shift = fract(input.seed * vec2f(7.31, 13.77));
  site.alongU = normalize(input.tangent.xyz);
  // V 增大的方向从导数看，不用切线的 w：glTF 的 w 配的是法线贴图的绿通道，朝 V 减小的一侧。
  let bitangent = cross(input.normal, site.alongU);
  let turn = dot(cross(dpdx(input.worldPosition), dpdy(input.worldPosition)), input.normal);
  let turnUv = site.uvDx.x * site.uvDy.y - site.uvDx.y * site.uvDy.x;
  site.alongV = bitangent * select(1.0, -1.0, turn * turnUv < 0.0);

  let bake = readBake(input);
  site.worldNormal = normalize(
    site.alongU * bake.tilt.x + bitangent * (input.tangent.w * bake.tilt.y)
      + input.normal * sqrt(max(0.01, 1.0 - dot(bake.tilt, bake.tilt))),
  );
  site.normal = localForm(input, site, bake.tilt);
  site.convex = saturate(bake.masks.r * 2.0 - 1.0);
  site.concave = saturate(1.0 - bake.masks.r * 2.0);
  site.openness = bake.masks.g;
  site.part = bake.masks.b;
  site.near = bake.masks.a;
  site.piece = bake.piece;
  site.waterline = bake.waterline;
  return site;
}

// 把烘焙法线的倾斜加到物体空间的面法线上。切线在物体空间里朝哪，由位置和 UV 的导数反推。
fn localForm(input: SurfaceInput, site: Site, tilt: vec2f) -> vec3f {
  let face = normalize(input.localNormal);
  let area = site.uvDx.x * site.uvDy.y - site.uvDx.y * site.uvDy.x;
  let towardU = (site.positionDx * site.uvDy.y - site.positionDy * site.uvDx.y) * sign(area);
  let flatU = towardU - face * dot(towardU, face);
  let size = length(flatU);
  if (size < 1e-12) {
    return face;
  }
  let along = flatU / size;
  let across = cross(face, along) * input.tangent.w;
  return normalize(along * tilt.x + across * tilt.y + face * sqrt(max(0.01, 1.0 - dot(tilt, tilt))));
}

// 沿 UV 的坡度（高度每米涨多少米）换成世界空间里法线要让开的方向。
fn bendFromUv(site: Site, slope: vec2f) -> vec3f {
  return site.alongU * slope.x + site.alongV * slope.y;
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
fn tangentView(input: SurfaceInput, site: Site) -> vec3f {
  return normalize(vec3f(
    dot(input.viewDirection, site.alongU),
    dot(input.viewDirection, site.alongV),
    max(dot(input.viewDirection, input.normal), 0.05),
  ));
}
