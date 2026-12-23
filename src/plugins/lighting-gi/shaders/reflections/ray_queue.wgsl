// 屏幕空间没追到、要改用 BVH 的光线。开头四个字兼作间接派发的参数。
struct RayQueue {
  groupsX: atomic<u32>,
  groupsY: u32,
  groupsZ: u32,
  count: atomic<u32>,
  // 低分辨率的格子坐标，x 在低 16 位
  tiles: array<u32>,
}

const QUEUE_GROUP_SIZE = 64;
