import {
  defineRuntimeComponent,
  Emitter,
  Light,
  type Entity,
  type PluginContext,
  type System,
} from '#engine';
import type { z } from 'zod';
import type { EffectLibrary } from '../effects/effectLibrary.ts';
import type { EffectLight } from '../effects/lightSchema.ts';
import { Replay } from '../emitters/components.ts';

type LightConfig = z.output<typeof Light.schema>;

/** 弱到看不见就关掉，不占灯的名额。 */
const FAINTEST = 0.01;

interface Lamp {
  readonly entity: Entity;
  readonly config: EffectLight;
  level: number;
}

/** 挂在 Emitter 实体上：特效自带的灯，第一次喷时才造，跟实体一起没。 */
const EffectLamps = defineRuntimeComponent<{ readonly lamps: readonly Lamp[]; age: number }>('EffectLamps');

/** 特效里写的灯：喷的时候亮，停了暗下去，亮度跟着 rate 走。放在怪物摆好姿势之后、算变换之前。 */
export function createEffectLightSystem(library: EffectLibrary, spawn: PluginContext['spawn']): System {
  const install = (entity: Entity, lights: readonly EffectLight[]): Lamp[] =>
    lights.map((config) => {
      const components = { Transform: { position: config.offset }, Light: { ...lightConfig(config, 0) } };
      return { entity: spawn({ name: 'effect_light', components }, entity), config, level: 0 };
    });
  return {
    name: 'vfx.effectLights',
    phase: 'procedural',
    update({ world, dt }) {
      for (const [entity, { effect, active, rate }] of [...world.query(Emitter)]) {
        const { lights } = library.effect(effect);
        const known = world.get(entity, EffectLamps);
        if (lights.length === 0 || (!known && !active)) continue;
        const state = known ?? world.set(entity, EffectLamps, { lamps: install(entity, lights), age: 0 });
        const { every = Infinity } = world.get(entity, Replay) ?? {};
        state.age = active ? (state.age + dt) % every : 0;
        for (const lamp of state.lamps) {
          const isLit = active && state.age < (lamp.config.duration ?? Infinity);
          lamp.level = approach(lamp, isLit ? rate : 0, dt);
          world.set(lamp.entity, Light, lightConfig(lamp.config, lamp.level));
        }
      }
    },
  };
}

/** 变亮和变暗各有各的快慢。 */
function approach({ config, level }: Lamp, target: number, dt: number): number {
  const time = target > level ? config.rise : config.fall;
  return time > 0 ? target + (level - target) * Math.exp(-dt / time) : target;
}

function lightConfig({ color, intensity, range, radius, flicker }: EffectLight, level: number): LightConfig {
  const shown = level > FAINTEST ? intensity * level : 0;
  // 火本身看得见，再打一次高光就重了
  return { kind: 'point', color, intensity: shown, range, radius, flicker, specular: 0, castShadow: false };
}
