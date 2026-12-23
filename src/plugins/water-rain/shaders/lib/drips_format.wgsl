// 滴水点的存储格式，写的人和读的人共用。
struct DripSite {
  /** 檐口的位置。 */
  edge: vec3f,
  /** 正下方落点的高度。 */
  ground: f32,
  /** 从檐口往外的水平方向。 */
  outward: vec2f,
  /** 汇到这里的水有多少，0–1。 */
  supply: f32,
  seed: u32,
}
