// 间接光各 pass 共用的每帧参数。占用组 1 的 45 号绑定。
struct GiFrame {
  // traceLights 里有几盏灯
  lightCount: u32,
  // 光追低模最多偏离画面里的模型多少，米
  proxyError: f32,
  // 画面里的模型换粗一级后最多再偏几个像素
  lodPixelError: f32,
}

@group(1) @binding(45) var<uniform> giFrame: GiFrame;
