import { FIXED_STEP } from '../../src/engine/core/clock.ts';
import type { EntityConfig } from '../../src/engine/scene/sceneConfig.ts';
import { ambushSchema } from '../../src/plugins/creatures/behavior/ambush.ts';
import { Body } from '../../src/plugins/creatures/bridge/components.ts';
import type { ScenePerception } from '../../src/plugins/creatures/bridge/scenePerception.ts';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { isCreature, SceneWorld } from './sceneWorld.ts';

/** 天气一轮里雨刚停的时刻，秒。 */
const DRY = 30;
const WALK = 3;

/** 正式场景里只放其中一只怪，人从远处走过去。 */
export class SceneBench {
  /** 它要去的地方，和最后一段路的方向。 */
  readonly goal: Vec3;
  readonly heading: Vec3;
  readonly perception: ScenePerception;
  private readonly scene: SceneWorld;
  private readonly hunter: Float32Array;

  constructor(scene: string, name: string, path?: readonly Vec3[]) {
    let route: readonly Vec3[] = [];
    this.scene = new SceneWorld(scene, DRY, (entities) => {
      const chosen = entities.find((entity) => entity.name === name);
      if (!chosen) throw new Error(`${scene} 里没有 ${name}，有：${creatureNames(entities).join('、')}`);
      route = path ?? routeOf(chosen);
      if (path) chosen.components.Creature = { ...chosen.components.Creature, ambush: { path } };
      return entities.filter((entity) => entity === chosen || !isCreature(entity));
    });
    this.goal = route[route.length - 1];
    this.heading = headingOf(route);
    this.hunter = this.scene.addHunter(vec3.addScaled(this.goal, this.heading, 24));
    this.perception = this.scene.perceive();
  }

  get time(): number {
    return this.scene.time - DRY;
  }

  get creature(): Creature | undefined {
    return [...this.scene.world.query(Body)][0]?.[1].creature;
  }

  /** 走一个固定步；人从远处走到怪要去的地方跟前 near 米，站着不动。 */
  step(near: number): void {
    const from: Vec3 = [...this.hunter];
    const way = vec3.sub(vec3.addScaled(this.goal, this.heading, near), from);
    way[1] = 0;
    const [x, , z] = vec3.addScaled(
      from,
      way,
      Math.min(1, (WALK * FIXED_STEP) / Math.max(vec3.length(way), 1e-6)),
    );
    this.hunter.set(this.perception.ground.project([x, 1, z]).position);
    this.scene.step();
  }
}

function creatureNames(entities: readonly EntityConfig[]): string[] {
  return entities.filter(isCreature).map(({ name }) => name ?? '没名字');
}
/** 从藏的地方到要去的地方；没有埋伏的就待在原地。 */
function routeOf({ components }: EntityConfig): readonly Vec3[] {
  const { position = [0, 0, 0] } = components.Transform as { position?: Vec3 };
  const { ambush } = (components.Creature ?? {}) as { ambush?: unknown };
  return [position, ...(ambush ? ambushSchema.parse(ambush).path : [])];
}

/** 最后一段路朝哪；原地不动的朝 +Z。 */
function headingOf(route: readonly Vec3[]): Vec3 {
  if (route.length < 2) return [0, 0, 1];
  const [from, to] = route.slice(-2);
  return vec3.normalize([to[0] - from[0], 0, to[2] - from[2]]);
}
