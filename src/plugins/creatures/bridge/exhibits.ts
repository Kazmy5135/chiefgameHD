import { type CameraPose, type ContentLibrary, type Entity, Transform, type World } from '#engine';
import { z } from 'zod';
import { behaviorSchema } from '../behavior/behaviorSchema.ts';
import { LINGER } from '../behavior/showcase.ts';
import { creatureSchema } from '../creature/definition.ts';
import { rotate, type Vec3, vec3, yawDirection } from '../math/vector.ts';
import { motionsSchema } from '../motion/motionSchema.ts';
import { Body, CreatureExhibit, Exhibited, type ExhibitConfig } from './components.ts';

const item = CreatureExhibit.schema;
/** 循环的站姿看多久，单次的演完再看多久，秒。 */
const LOOP_SECONDS = 5;
const SETTLE_SECONDS = 0.6;

/** `content/creatures/<名字>/showcase.json`：给人挑着看的动作清单。写了这份的怪才会列出来。 */
const showcaseList = z.strictObject({
  /** 看它的机位：盯着多高，离多远，米。 */
  view: z.strictObject({ height: z.number(), distance: z.number().positive() }),
  /** 在哪个场景里看：要抓着拱、挂着梁的怪有自己的。 */
  scene: z.string().default('creature_stage'),
  /** 每条都一样的写在这里，条目里写了的以条目为准。 */
  shared: z.record(z.string(), z.unknown()).default({}),
  items: z.array(z.record(z.string(), z.unknown()).and(z.object({ label: z.string() }))).min(1),
});

export interface ExhibitItem {
  readonly label: string;
  readonly exhibit: ExhibitConfig;
  /** 从放上台到演完一遍收住，秒；循环的给够看清一两个来回的长度。 */
  readonly seconds: number;
}

export interface ExhibitedCreature {
  /** 目录名，如 `old_boiler`。 */
  readonly id: string;
  readonly name: string;
  /** 看它的场景，在 `content/scenes/` 里。 */
  readonly scene: string;
  readonly view: { readonly height: number; readonly distance: number };
  readonly items: readonly ExhibitItem[];
}

/** 能看的怪，和每只能演的动作。 */
export function listExhibits(content: ContentLibrary): ExhibitedCreature[] {
  return content.list('creatures/').flatMap((path) => {
    const [, id, file] = path.split('/');
    if (file !== 'showcase') return [];
    const { view, scene, shared, items } = content.load(path, showcaseList);
    const { name } = content.load(`creatures/${id}`, z.looseObject({ name: z.string() }));
    const exhibits = items.map(({ label, ...rest }) => {
      const exhibit = item.parse({ creature: id, ...shared, ...rest });
      return { label, exhibit, seconds: secondsOf(content, exhibit) };
    });
    return [{ id, name, scene, view, items: exhibits }];
  });
}

function secondsOf(content: ContentLibrary, { creature, show, then, rest }: ExhibitConfig): number {
  const { motions, behavior } = content.load(`creatures/${creature}`, creatureSchema);
  const { states } = content.load(behavior, behaviorSchema);
  const all = content.load(motions, motionsSchema);
  const total = [show, ...then].reduce((sum, name) => {
    const act = name in states ? [states[name].enter ?? []].flat()[0] : name;
    const config = act === undefined ? undefined : all[act];
    const motion = config && 'mirrorOf' in config ? all[config.mirrorOf] : config;
    const lasts = motion && 'duration' in motion && !motion.loop;
    const drop = states[name]?.do?.dropDown as { time: number } | undefined;
    return sum + (lasts ? motion.duration : name === show ? 0 : (drop?.time ?? LINGER));
  }, 0);
  // 先歇 rest 秒才开始，演完再留一会儿看它收住
  return total === 0 ? LOOP_SECONDS : rest + total + SETTLE_SECONDS;
}

/** 换展台上的怪和动作；省略 stand 用场景里第一个展台。 */
export function showExhibit(world: World, exhibit: ExhibitConfig, stand = firstStand(world)): void {
  // 整份新的，重新点同一个动作也会从头演
  world.set(stand, CreatureExhibit, { ...exhibit });
}

/** 绕着台上那只看，它走到哪跟到哪，每帧调一次。yaw 0 是正对它出场时的脸，pitch 是俯角，都是度。 */
export function viewExhibit(
  world: World,
  { view }: ExhibitedCreature,
  { yaw = 35, pitch = 10, stand = firstStand(world) }: { yaw?: number; pitch?: number; stand?: Entity } = {},
): Pick<CameraPose, 'position' | 'target'> {
  const { position, rotation } = world.require(stand, Transform);
  const own = world.require(stand, CreatureExhibit).view;
  const tilt = ((pitch + own.pitch) * Math.PI) / 180;
  const flat = vec3.scale(yawDirection(((yaw + own.yaw) * Math.PI) / 180), Math.cos(tilt));
  const outward = rotate(vec3.add(flat, [0, Math.sin(tilt), 0]), [...rotation]);
  const target = own.at
    ? vec3.add([...position], rotate(own.at, [...rotation]))
    : vec3.add(standingAt(world, stand), [0, own.height ?? view.height, 0]);
  const [x, y, z] = vec3.addScaled(target, outward, view.distance / own.zoom);
  return { position: [x, y, z], target: [target[0], target[1], target[2]] };
}

/** 台上那只此刻在哪；还没进场时是展台。 */
function standingAt(world: World, stand: Entity): Vec3 {
  const exhibit = world.get(stand, Exhibited)?.entity;
  const body = exhibit === undefined ? undefined : world.get(exhibit, Body);
  return [...(body?.rendered.originPosition ?? world.require(stand, Transform).position)];
}

function firstStand(world: World): Entity {
  for (const [stand] of world.query(CreatureExhibit)) return stand;
  throw new Error('场景里没有展台，放一个带 CreatureExhibit 的实体');
}
