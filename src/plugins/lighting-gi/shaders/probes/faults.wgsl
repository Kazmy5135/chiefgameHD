// 算坏了的光线怎么记。trace.wgsl 把来历写在那条光线自己的结果里，blend.wgsl 当它没有光，同时抄一份给 CPU 去查。
// 正常的亮度不会是负的，所以拿红色为负当记号。

struct RayFault {
  // 打中的那块几何的根节点。模型重排也不变，CPU 靠它认出是谁
  root: u32,
  triangle: u32,
  // 太亮时是多少尼特；非数时是负的：-1 法线坏了，-2 查探针坏了，-3 灯或自发光坏了
  cause: f32,
}

const FAULT_NORMAL = -1.0;
const FAULT_PROBES = -2.0;
const FAULT_LIGHTS = -3.0;

fn packFault(fault: RayFault) -> vec3f {
  return vec3f(-1.0 - f32(fault.root), f32(fault.triangle), fault.cause);
}

fn isFault(color: vec3f) -> bool {
  return color.r < 0.0;
}
