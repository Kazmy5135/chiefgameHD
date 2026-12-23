// 水的长相参数，由 content/water/ 的配置给出。

struct WaterLook {
  absorption: vec3f,
  refractiveIndex: f32,
  scattering: vec3f,
  contactWidth: f32,
  /** 浅处搅起来的淡泥：颜色，最浓时盖住水底几成，水底比多深还深就没有了。 */
  siltColor: vec3f,
  siltAmount: f32,
  siltDepth: f32,
  /** 天光照进泥水再散出来的只剩几成。 */
  skyGlow: f32,
  foamColor: vec3f,
  /** 云把太阳摊成一大片：摊多开（当成多出来的坡度方差），还成一束的剩几成。 */
  sunSpread: f32,
  sunBeam: f32,
  /** 灯火的倒影再亮几成。 */
  lampGain: f32,
  foamCoverage: f32,
  /** 暴雨时碎沫盖住多少。 */
  rainFroth: f32,
  /** 暴雨时几成水面是雨坑。 */
  rainPits: f32,
  /** 暴雨溅起的水雾，正对着看的不透明度。 */
  spray: f32,
  /** 油膜厚度范围，纳米。 */
  filmThickness: vec2f,
  iridescence: f32,
  /** 网格：圈 i 的半径 = spacing / growth · (e^(growth·i) - 1)。 */
  /** 沿视线方向取几个倒影样本。 */
  reflectionTaps: u32,
  gridSpacing: f32,
  gridGrowth: f32,
  gridSegments: u32,
  /** 近焦、远焦、图案边长。 */
  causticFocus: vec3f,
  /** 镜像相机；见 mirrorCamera.ts。 */
  mirrorViewProjection: mat4x4f,
}
@group(1) @binding(0) var<uniform> look: WaterLook;
