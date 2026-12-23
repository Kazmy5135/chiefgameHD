#include "engine/shaders/surface.wgsl"
#include "engine/shaders/rain_shelter.wgsl"
fn applyWeather(surface: Surface, input: SurfaceInput) -> Surface {
  var wet = surface;
  let amount = frame.wetness * rainExposure(input.worldPosition);
  wet.albedo *= mix(1.0, 0.55, amount);
  wet.roughness *= mix(1.0, 0.35, amount);
  return wet;
}
