// SURFACE_WEATHER 钩子的默认实现：不受天气影响。
#include "engine/shaders/surface.wgsl"

fn applyWeather(surface: Surface, input: SurfaceInput) -> Surface {
  return surface;
}
