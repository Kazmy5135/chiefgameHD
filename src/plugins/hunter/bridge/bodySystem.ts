import {
  Attachment,
  type Entity,
  findGround,
  FIXED_STEP,
  Interpolated,
  ModelInstance,
  Parent,
  type PluginContext,
  type System,
  type SystemContext,
  Transform,
  type World,
} from '#engine';
import { GameEventReader, gameState } from '#game';
import { Pose, quat, type Quat, rotate, unrotate, type Vec3, vec3, yawOf } from '../../creatures/kit.ts';
import { Figure, type Footing } from '../body/figure.ts';
import type { HunterState } from '../hunterState.ts';
import { HunterBody, Live, type LiveBody } from './components.ts';
import { readHunter } from './readHunter.ts';
import { dress, wornModels } from './wardrobe.ts';

/** 脚下的地低这么多就当没有，脚悬在台沿外，不去够，米。 */
const EDGE = 0.6;
/** 掉一点血晃多重。 */
const JOLT = 1.5;
/** 站着淋雨、烫脚不算挨打，不晃。 */
const UNFELT = new Set(['scald', 'drown']);

/**
 * 读玩法状态，走骨架，写进模型。
 * 插件的固定步排在玩法前面，这一步读到的还是上一步的状态。所以先欠着，等下一个固定步开头、
 * 或画之前再补上：每一步的状态都走到，画出来的也是最新的。
 */
export class BodySystem {
  readonly systems: readonly System[];
  private readonly context: PluginContext;
  private readonly events = new GameEventReader();
  private owed = false;

  constructor(context: PluginContext) {
    this.context = context;
    this.systems = [
      {
        name: 'hunter.step',
        phase: 'fixed',
        update: (step) => {
          if (this.owed) this.advance(step);
          this.owed = true;
        },
      },
      { name: 'hunter.draw', phase: 'procedural', update: (frame) => this.draw(frame) },
    ];
  }

  private advance({ world, time }: SystemContext): void {
    const game = gameState(world);
    const ground = groundOf(world);
    for (const [entity, { definition }] of [...world.query(HunterBody)]) {
      const live = world.get(entity, Live) ?? this.enter(world, entity, definition);
      if (!live) continue;
      const isPlayed = game !== undefined && world.get(entity, Parent) === game.hunter.entity;
      const state = isPlayed ? readHunter(game, time) : standing(world, entity);
      live.figure.step(state, ground, FIXED_STEP);
    }
  }

  private draw(frame: SystemContext): void {
    const { world, alpha } = frame;
    this.feelHits(world);
    if (this.owed) this.advance(frame);
    this.owed = false;
    for (const [entity, { figure, rendered }] of world.query(Live)) {
      rendered.interpolate(figure.previousPose, figure.pose, alpha);
      place(world, entity, rendered, alpha);
    }
    for (const [entity, { asset, pose }] of world.query(ModelInstance)) {
      const live = world.get(entity, Live) ?? world.get(world.get(entity, Parent) ?? entity, Live);
      live?.retargets.get(asset)?.write(live.rendered, pose);
    }
  }

  /** 身子长短照模型来，模型没载完就等下一步。 */
  private enter(world: World, entity: Entity, path: string): LiveBody | undefined {
    const models = wornModels(world, entity, (part) => world.get(part, Attachment) !== undefined);
    if (!models) return undefined;
    const { definition, retargets } = dress(this.context.content, path, models);
    const figure = new Figure(definition, this.context.random.fork());
    return world.set(entity, Live, { figure, retargets, rendered: new Pose(definition.rig.skeleton) });
  }

  private feelHits(world: World): void {
    const played = gameState(world)?.hunter.entity;
    for (const event of this.events.read(world)) {
      if (event.type !== 'hurt' || UNFELT.has(event.kind)) continue;
      for (const [entity, { figure }] of world.query(Live)) {
        if (world.get(entity, Parent) === played) figure.hit([...event.direction], event.damage * JOLT);
      }
    }
  }
}

/** 没有东西托着的地方，地面当在这么深的地方，米。 */
const ABYSS = -100;

function groundOf(world: World): Footing {
  return {
    project: ([x, y, z]) => {
      const hit = findGround(world, [x, y, z]);
      if (!hit || hit.height < y - EDGE) return { position: [x, y, z], normal: [0, 1, 0] };
      return { position: [x, hit.height, z], normal: [...hit.normal] };
    },
    open: {
      project: ([x, y, z]) => {
        const hit = findGround(world, [x, y, z]);
        return { position: [x, hit?.height ?? ABYSS, z], normal: [...(hit?.normal ?? [0, 1, 0])] as Vec3 };
      },
    },
  };
}

/** 最外层的实体这一帧画在哪；玩法里的人在两个固定步之间插值。 */
function placeOf(world: World, entity: Entity, alpha: number): { position: Vec3; rotation: Quat } {
  const { position, rotation } = world.require(entity, Transform);
  const from = world.get(entity, Interpolated);
  if (!from) return { position: [...position], rotation: [...rotation] };
  return {
    position: vec3.lerp([...from.position], [...position], alpha),
    rotation: quat.slerp([...from.rotation], [...rotation], alpha),
  };
}

/** 没在玩：在原地站着，看模型、截图用。 */
function standing(world: World, entity: Entity): HunterState {
  const { position, rotation } = placeOf(world, world.get(entity, Parent) ?? entity, 1);
  return {
    position,
    yaw: yawOf(rotate([0, 0, 1], rotation)),
    velocity: [0, 0, 0],
    action: undefined,
    posture: 'free',
    wet: 0,
    tired: 0,
    focus: undefined,
    aimPitch: 0,
    hookOut: false,
    handles: {},
  };
}

/** 身子转得比人慢一点、上台阶时高低缓一缓，差出来的这点写在自己的 Transform 上，不动玩法的人。 */
function place(world: World, entity: Entity, pose: Pose, alpha: number): void {
  const parent = world.get(entity, Parent);
  if (parent === undefined) return;
  const from = placeOf(world, parent, alpha);
  const { position, rotation } = world.require(entity, Transform);
  position.set(unrotate(vec3.sub(pose.originPosition, from.position), from.rotation));
  rotation.set(quat.mul(quat.conjugate(from.rotation), pose.originRotation));
}
