import {
  defineRuntimeComponent,
  Transform,
  WorldMatrix,
  type PluginContext,
  type World,
  type WorldMatrixData,
} from '#engine';
import type { HookState, Position } from '#game';
import { mat3, mat4, quat, vec3, type Mat3 } from 'wgpu-matrix';
import { chainCurve, type Slack } from './chainCurve.ts';
import { handOf } from './hand.ts';
import { approach, type Moment, type Reaction } from './reaction.ts';

/** 一截四环。比手里拿的那条粗三分之一：甩出去十来米远，照实画就看不清了。 */
const CHAIN = { links: 4, pitch: 0.075, wire: 0.0105, width: 0.067 } as const;
const SPACING = CHAIN.links * CHAIN.pitch;
/** 钩子够得着 12 米，松着会长一些。 */
const LONGEST = 15;
const MATERIAL = 'materials/iron_cast';
/** 收着的时候缩成看不见的一点。 */
const FOLDED = 1e-4;

/** 钩的模型：原点在握点，+Y 往钩弯。吃住东西的钩弯在前面，接链子的尾环在后面，米。 */
const HOOK = { gltf: 'models/barto_hook.glb', bite: 0.3, ring: 0.15 } as const;

/** 甩出去、往回收时链子的松劲。 */
const LOOSE: Readonly<Record<'flying' | 'returning', { sag: number; wave: number }>> = {
  flying: { sag: 0.03, wave: 0.22 },
  returning: { sag: 0.1, wave: 0.12 },
};
/** 甩动一秒走多少弧度。 */
const SWING = 16;
/** 绷直用多少秒；绷直以后嗡嗡地抖，多少秒停。 */
const TIGHTENING = 0.09;
const RINGING = { amplitude: 0.07, speed: 90, fade: 0.35 } as const;

const Segment = defineRuntimeComponent<{ readonly index: number }>('HookChainSegment');
const Head = defineRuntimeComponent<true>('ThrownHookHead');

/** 甩出去的钩和拖在后面的铁链：飞着的时候甩弯，钩住就绷直、抖几下，收回来又松了。 */
export class ThrownHook implements Reaction {
  private readonly spawn: PluginContext['spawn'];
  /** 0 绷直，1 松着。 */
  private looseness = 1;
  private phase = 0;
  private sinceLatch = 0;

  constructor(spawn: PluginContext['spawn']) {
    this.spawn = spawn;
  }

  update({ world, game: { hunter }, dt }: Moment): void {
    // 一开局就造好，甩第一下才不卡
    if (world.query(Segment).next().done) this.fill(world);
    const { hook } = hunter;
    if (hook.phase === 'idle') {
      this.looseness = 1;
      this.lay(world, [hunter.position]);
      this.aim(world, hunter.position, undefined);
      return;
    }
    this.phase += SWING * dt;
    const isTaut = hook.phase === 'latched';
    this.sinceLatch = isTaut ? this.sinceLatch + dt : 0;
    this.looseness = approach(this.looseness, isTaut ? 0 : 1, TIGHTENING, dt);
    const hand = handOf(world, hunter);
    const heading = headingFrom(hand, hook.tip);
    this.aim(world, behind(hook.tip, heading, HOOK.bite), heading);
    const ring = behind(hook.tip, heading, HOOK.bite + HOOK.ring);
    this.lay(world, chainCurve(ring, hand, SPACING, this.slackOf(hook)));
  }

  private slackOf({ phase }: HookState): Slack {
    if (phase === 'flying' || phase === 'returning') {
      const { sag, wave } = LOOSE[phase];
      return { sag: sag * this.looseness, wave: wave * this.looseness, phase: this.phase };
    }
    const { amplitude, speed, fade } = RINGING;
    const ringing = amplitude * Math.exp(-this.sinceLatch / fade) * Math.cos(this.sinceLatch * speed);
    const loose = LOOSE.flying;
    return { sag: 0.006 + loose.sag * this.looseness, wave: loose.wave * this.looseness + ringing, phase: 0 };
  }

  private fill(world: World): void {
    const model = { generator: 'hook_chain', params: CHAIN, materials: { default: MATERIAL } };
    for (let index = 0; index < LONGEST / SPACING; index++) {
      const entity = this.spawn({ name: 'hook_chain', components: { Model: model } });
      world.set(entity, Segment, { index });
    }
    const head = this.spawn({ name: 'thrown_hook', components: { Model: { gltf: HOOK.gltf } } });
    world.set(head, Head, true);
  }

  /** 钩头摆在 at，朝着 heading；不朝哪就收起来。 */
  private aim(world: World, at: Position, heading: Position | undefined): void {
    for (const [, , transform, matrix] of world.query(Head, Transform, WorldMatrix))
      show(transform, matrix, at, heading);
  }

  /** 一截一截摆在点与点之间，用不着的收起来。 */
  private lay(world: World, points: readonly Position[]): void {
    for (const [, { index }, transform, matrix] of world.query(Segment, Transform, WorldMatrix)) {
      const isUsed = index < points.length - 1;
      const at = points[isUsed ? index : 0];
      show(transform, matrix, at, isUsed ? headingFrom(at, points[index + 1]) : undefined);
    }
  }
}

function show(
  transform: { position: Float32Array; rotation: Float32Array; scale: Float32Array },
  matrix: WorldMatrixData,
  at: Position,
  heading: Position | undefined,
): void {
  // 刚露出来的没有上一帧，不能当成从别处飞过来的
  if (heading && transform.scale[0] !== 1) matrix.motion = 'new';
  transform.scale.fill(heading ? 1 : FOLDED);
  transform.position.set(at);
  if (heading) quat.fromMat(facing(heading), transform.rotation);
}

/** +Y 朝 heading，+Z 尽量朝下：钩弯垂着，从哪边看都认得出是钩。 */
function facing(heading: Position): Mat3 {
  const y = vec3.create(...heading);
  const across = vec3.cross(y, [0, -1, 0]);
  const x = vec3.length(across) > 1e-3 ? vec3.normalize(across) : vec3.create(1, 0, 0);
  return mat3.fromMat4(mat4.create(...x, 0, ...y, 0, ...vec3.cross(x, y), 0, 0, 0, 0, 1));
}

function headingFrom(from: Position, to: Position): Position {
  const [x, y, z] = vec3.normalize(vec3.subtract([...to], [...from]));
  return [x, y, z];
}

function behind(at: Position, heading: Position, distance: number): Position {
  return [at[0] - heading[0] * distance, at[1] - heading[1] * distance, at[2] - heading[2] * distance];
}
