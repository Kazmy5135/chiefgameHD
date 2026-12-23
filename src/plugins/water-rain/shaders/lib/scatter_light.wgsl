// 照到雨丝、水花、滴水这类小水珠上的光。水珠主要往前散射，所以逆着灯看最亮，
// 没有灯的地方几乎看不见。返回已预曝光的亮度。
// check: SHADOW_SAMPLES=4
#include "engine/shaders/math.wgsl"
#include "engine/shaders/indirect.wgsl"
#include "plugins/water-rain/shaders/lib/scene_light.wgsl"

/** Henyey-Greenstein，前向为主，再掺一点均匀的。 */
fn dropPhase(cosine: f32) -> f32 {
  const g = 0.72;
  let forward = (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g - 2.0 * g * cosine, 1.5));
  return mix(0.25 / PI, forward, 0.75);
}

/** viewDirection 从相机指向水珠。 */
fn scatteredLight(position: vec3f, viewDirection: vec3f) -> vec3f {
  let up = vec3f(0.0, 1.0, 0.0);
  var light = (sampleIrradiance(position, up) + sampleIrradiance(position, -up)) * 0.5;
  let sun = arrivingSun();
  light += sun.irradiance * dropPhase(dot(sun.direction, viewDirection)) * sunShadowAt(position, 0.5);
  let cluster = clusterAt(position);
  for (var word = 0u; word < LIGHT_MASK_WORDS; word++) {
    var mask = lightMask(cluster, word);
    while (mask != 0u) {
      let source = lights[word * 32u + firstTrailingBit(mask)];
      mask &= mask - 1u;
      let arriving = arrivingLight(source, position);
      if (arriving.irradiance.r > 1e-4) {
        light += arriving.irradiance * dropPhase(dot(arriving.direction, viewDirection))
          * lightShadowAt(source, position, 0.5);
      }
    }
  }
  return light;
}
