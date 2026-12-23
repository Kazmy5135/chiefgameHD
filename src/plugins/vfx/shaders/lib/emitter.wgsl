// 发射器这一步的状态，由 emitters/emitterRecord.ts 写入，字段顺序两边一致（单元测试核对）。
struct Emitter {
  // 局部三个轴在世界里的样子，含缩放；粒子沿 axisY 喷出
  axisX: vec3f,
  layer: u32,
  axisY: vec3f,
  seed: u32,
  axisZ: vec3f,
  capacity: u32,
  position: vec3f,
  // 这一步放出的粒子序号从 spawnFirst 起，共 spawnCount 个；序号对 capacity 取余就是槽
  spawnFirst: u32,
  previousPosition: vec3f,
  spawnCount: u32,
  velocity: vec3f,
  vigor: f32,
  isActive: u32,
}

struct Block {
  emitter: u32,
  firstSlot: u32,
  firstLane: u32,
}
