import type { TracedLight } from './traceSource.ts';

/** engine/shaders/light_types.wgsl 里 Light 的大小，以 32 位字计；引擎改了结构，单元测试会报。 */
const LIGHT_WORDS = 24;
const KINDS = { point: 0, spot: 1, rect: 2 } as const;
const NO_SHADOW_LAYER = -1;

/** 写成 Light 数组。引擎的 lights 只有画面里的灯，间接光要全场的，所以另备一份。 */
export function packLights(lights: readonly TracedLight[]): ArrayBuffer {
  const floats = new Float32Array(Math.max(1, lights.length) * LIGHT_WORDS);
  const words = new Int32Array(floats.buffer);
  lights.forEach(({ kind, position, direction, intensity, range, cone }, index) => {
    const at = index * LIGHT_WORDS;
    floats.set(position, at);
    floats[at + 3] = range;
    floats.set(intensity, at + 4);
    words[at + 7] = KINDS[kind];
    floats.set(direction, at + 8);
    floats.set(coneFalloff(cone), at + 17);
    words[at + 19] = NO_SHADOW_LAYER;
    floats[at + 20] = 1;
  });
  return floats.buffer;
}

/** 边缘亮度 = saturate(cos × scale + offset)²；不是聚光灯就恒为 1。 */
function coneFalloff(cone: TracedLight['cone']): [scale: number, offset: number] {
  if (!cone) return [0, 1];
  const [inner, outer] = cone.map(Math.cos);
  const scale = 1 / Math.max(inner - outer, 1e-4);
  return [scale, -outer * scale];
}
