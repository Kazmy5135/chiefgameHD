import { mat4, vec3, type Mat4 } from 'wgpu-matrix';
import type { World } from '../ecs/world.ts';
import { StructBuffer, type StructLayout } from '../gpu/structLayout.ts';
import { Light, WorldMatrix, type LightConfig } from '../scene/components.ts';
import type { View } from './view.ts';

/** 分簇掩码只有 256 位。 */
export const MAX_LIGHTS = 256;

const KINDS = { point: 0, spot: 1, rect: 2 } as const;

export interface SceneLight {
  readonly config: LightConfig;
  readonly position: Float32Array;
  readonly direction: Float32Array;
  readonly right: Float32Array;
  /** 已算上闪烁的强度系数。 */
  readonly dimming: number;
  /** 第一层阴影的下标，-1 没有。 */
  shadowLayer: number;
}

/** 收集全场的灯：照得到画面的在前，同类里近的在前。画面外的也留着，倒影和间接光用得上；超出上限时舍弃最后的。 */
export function extractLights(world: World, view: View, time: number): SceneLight[] {
  const lights: { light: SceneLight; isVisible: boolean; distance: number }[] = [];
  for (const [entity, config, { current }] of world.query(Light, WorldMatrix)) {
    const position = mat4.getTranslation(current) as Float32Array;
    if (config.intensity === 0) continue;
    const light: SceneLight = {
      config,
      position,
      direction: axis(current, 1, -1),
      right: axis(current, 0, 1),
      dimming: 1 - config.flicker * flame(time, entity),
      shadowLayer: -1,
    };
    const isVisible = view.frustum.intersects([...position, config.range]);
    lights.push({ light, isVisible, distance: vec3.distance(position, view.position as number[]) });
  }
  lights.sort((a, b) => Number(b.isVisible) - Number(a.isVisible) || a.distance - b.distance);
  return lights.slice(0, MAX_LIGHTS).map(({ light }) => light);
}

/** 写成 light_types.wgsl 的 Light 数组。 */
export function packLights(lights: readonly SceneLight[], layout: StructLayout): StructBuffer {
  const buffer = new StructBuffer(layout, Math.max(1, lights.length));
  lights.forEach(({ config, position, direction, right, dimming, shadowLayer }, i) => {
    const intensity = config.color.map((channel) => channel * config.intensity * dimming);
    const [width, height] = config.kind === 'rect' ? config.size : [0, 0];
    const shape = { radius: config.radius, halfWidth: width / 2, halfHeight: height / 2 };
    const values = { position, direction, right, intensity, shadowLayer, kind: KINDS[config.kind] };
    buffer.setAll(
      { ...values, ...shape, range: config.range, specular: config.specular, ...spotCone(config) },
      i,
    );
  });
  return buffer;
}

function spotCone(config: LightConfig): { spotScale: number; spotOffset: number } {
  if (config.kind !== 'spot') return { spotScale: 0, spotOffset: 1 };
  const inner = Math.cos((config.innerAngle * Math.PI) / 180);
  const outer = Math.cos((config.outerAngle * Math.PI) / 180);
  const spotScale = 1 / Math.max(inner - outer, 1e-4);
  return { spotScale, spotOffset: -outer * spotScale };
}

function axis(matrix: Mat4, index: 0 | 1 | 2, sign: 1 | -1): Float32Array {
  return vec3.normalize(vec3.mulScalar(mat4.getAxis(matrix, index), sign)) as Float32Array;
}

/** 0–1 的火苗起伏，由几个不成倍数的频率叠成，每盏灯相位不同。 */
function flame(time: number, entity: number): number {
  const phase = entity * 1.7;
  const wave =
    Math.sin(time * 9.1 + phase) + Math.sin(time * 14.3 + phase * 2.3) + Math.sin(time * 3.7 + phase);
  return (wave + 3) / 6;
}
