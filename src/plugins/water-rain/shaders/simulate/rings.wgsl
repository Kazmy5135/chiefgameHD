// 雨圈的参数，和这一刻正在扩散的每一圈。
struct Rings {
  tile: f32,
  /** 每边分几格。 */
  cells: i32,
  layers: u32,
  time: f32,
  /** 落雨的格子比例。 */
  rain: f32,
  speed: f32,
  lifetime: f32,
  amplitude: f32,
  wavelength: f32,
}
@group(1) @binding(1) var<uniform> rings: Rings;

/** 一格一滴，按层、行、列排。x、z 是格内位置（0–1），age 是砸下来多久（秒），size 为 0 表示这格没有。 */
struct RingDrop {
  place: vec2f,
  age: f32,
  size: f32,
}
