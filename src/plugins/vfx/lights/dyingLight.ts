import { defineComponent, Light, type Entity, type System } from '#engine';
import { z } from 'zod';

type LightConfig = z.output<typeof Light.schema>;

/** 三段：先缩成一点，再变红，再没。 */
const REDDENING = 0.55;
const GOING_OUT = 0.8;
/** 缩成一点时照得到的范围剩多少。 */
const SMALLEST = 0.25;
const EMBER_COLOR = [1, 0.09, 0.02] as const;

/**
 * 挂在有 Light 的实体上：眼睛、囊、炉膛里的光怎么灭。`active` 变真时开始灭，变假就恢复原样。
 * 照在旁边东西上的亮斑跟着一起缩小；发光的材质由模型那边自己收。
 */
export const DyingLight = defineComponent(
  'DyingLight',
  z.strictObject({ active: z.boolean().default(false), duration: z.number().positive().default(1.4) }),
);

export function createDyingLightSystem(): System {
  const dying = new Map<Entity, { readonly original: LightConfig; age: number }>();
  return {
    name: 'vfx.dyingLight',
    phase: 'late',
    update({ world, dt }) {
      for (const entity of dying.keys()) if (!world.get(entity, DyingLight)) dying.delete(entity);
      for (const [entity, { active, duration }, light] of world.query(DyingLight, Light)) {
        const state = dying.get(entity);
        if (active) {
          const { original, age } = state ?? { original: light, age: 0 };
          dying.set(entity, { original, age: age + dt });
          world.set(entity, Light, fade(original, (age + dt) / duration));
        } else if (state) {
          world.set(entity, Light, state.original);
          dying.delete(entity);
        }
      }
    },
  };
}

/** progress：0 刚开始灭，1 灭了。 */
export function fade(light: LightConfig, progress: number): LightConfig {
  const shrink = 1 - (1 - SMALLEST) * smoothstep(0, REDDENING, progress);
  const redness = smoothstep(REDDENING * 0.7, GOING_OUT, progress);
  const left = 1 - smoothstep(GOING_OUT, 1, progress);
  const color = light.color.map((value, i) => value + (EMBER_COLOR[i] - value) * redness);
  return {
    ...light,
    color: color as [number, number, number],
    range: light.range * shrink,
    radius: light.radius * shrink,
    // 发光的面积小了，强度跟着平方掉
    intensity: light.intensity * shrink * shrink * left,
  };
}

function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(Math.max((value - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
}
