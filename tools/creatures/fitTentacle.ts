/**
 * 把空间里的一条曲线换成触腕的通道值，摆关键姿势时不用猜角度。
 *
 *   node tools/creatures/fitTentacle.ts --creature eaves_sovereign --poses output/poses.json
 *
 * poses.json：`{ "名字": { "tentacle": "arm_l1", "curve": [[x,y,z], …], "body": [x,y,z] } }`。
 * 曲线从腕根画起，用怪物自己的坐标；body 是那一刻身体的位移，不写就是没动。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { Random } from '#engine';
import type { CreatureDefinition } from '../../src/plugins/creatures/creature/definition.ts';
import { type Vec3, vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { boneNames, tipName } from '../../src/plugins/creatures/modules/tentacleSchema.ts';
import { homeDirection, TentacleShape } from '../../src/plugins/creatures/modules/tentacleShape.ts';
import { isLeft, mirrorName } from '../../src/plugins/creatures/rig/mirror.ts';
import { Stage } from './stage.ts';

const FITTED = ['yaw', 'pitch', 'bend_a', 'bend_b', 'bend_c', 'side_a', 'side_b', 'side_c'] as const;
type Channel = (typeof FITTED)[number];
export type Fit = Record<Channel, number>;

/** 每一轮步长缩小多少，一共几轮；起步 40 度，最后不到半度。 */
const SHRINK = 0.72;
const ROUNDS = 16;
/** 同样贴合时选弯得少的：每度的代价，米²。 */
const BEND_COST = 1e-6;
/** 仰角不翻过头顶：翻过去的等于换个方位，两个关键姿势之间会白转一大圈。 */
const MAX_PITCH = 100;

export interface FitRequest {
  readonly tentacle: string;
  readonly curve: readonly Vec3[];
  readonly body?: Vec3;
  /** 从这组值出发找，和上一个关键姿势连得顺；不写就到处试。 */
  readonly from?: Fit;
}

/** 返回通道值和各节点离曲线的平均距离，米。 */
export function fitTentacle(
  { rig }: CreatureDefinition,
  { tentacle, curve, body = [0, 0, 0], from }: FitRequest,
): { channels: Fit; error: number } {
  const config = rig.tentacles.get(tentacle);
  if (!config) throw new Error(`没有触腕 ${tentacle}`);
  const { skeleton } = rig;
  const nodes = [...boneNames(config), tipName(config)].map((name) => skeleton.indexOf(name));
  const lengths = nodes.slice(1).map((node) => vec3.length(skeleton.offset[node]));
  const root = vec3.add(skeleton.bindPosition[nodes[0]], body);
  const sense = isLeft(tentacle) && mirrorName(tentacle) !== tentacle ? -1 : 1;
  const { azimuth } = homeDirection(skeleton.offset[nodes[1]]);
  const shape = new TentacleShape(config, azimuth, sense, new Random(1));
  const ranges = FITTED.map((name) => {
    const channel = rig.channels.indexOf(`${tentacle}.${name}`);
    const [min, max] = [rig.min[channel], rig.max[channel]];
    return name === 'pitch' ? [Math.max(min, -MAX_PITCH), Math.min(max, MAX_PITCH)] : [min, max];
  });
  const allowed = (values: Fit): boolean =>
    FITTED.every((name, i) => values[name] >= ranges[i][0] && values[name] <= ranges[i][1]);
  let travelled = 0;
  const goals = lengths.map((length) => pointAlong(curve, (travelled += length)));

  const distances = (values: Fit): number[] => {
    let point = root;
    const directions = shape.directions(
      (name) => (name in values ? values[name as Channel] : 0),
      undefined,
      0,
    );
    return directions.map((direction, i) => {
      point = vec3.addScaled(point, direction, lengths[i]);
      return vec3.distance(point, goals[i]);
    });
  };
  const cost = (values: Fit): number =>
    allowed(values)
      ? distances(values).reduce((sum, distance) => sum + distance ** 2, 0) +
        FITTED.reduce((sum, name) => sum + values[name] ** 2 * BEND_COST, 0)
      : Infinity;

  const starts = from
    ? [from]
    : [-120, -60, 0, 60, 120].flatMap((yaw) => [-70, 0, 70].map((pitch) => ({ ...initial(), yaw, pitch })));
  const candidates = starts.map((start) => descend(start, cost));
  const costs = candidates.map(cost);
  const best = candidates[costs.indexOf(Math.min(...costs))];
  const error = distances(best).reduce((sum, distance) => sum + distance, 0) / lengths.length;
  return { channels: best, error };
}

const initial = (): Fit => Object.fromEntries(FITTED.map((name) => [name, 0])) as Fit;

function descend(start: Fit, cost: (values: Fit) => number): Fit {
  let best = start;
  let least = cost(best);
  for (let round = 0, step = 40; round < ROUNDS; round++, step *= SHRINK) {
    for (let improved = true, tries = 0; improved && tries < 12; tries++) {
      improved = false;
      for (const name of FITTED) {
        for (const change of [step, -step]) {
          const next = { ...best, [name]: best[name] + change };
          const value = cost(next);
          if (value >= least) continue;
          best = next;
          least = value;
          improved = true;
        }
      }
    }
  }
  return best;
}

/** 沿折线走 distance 米；走过头就顺着最后一段延长。 */
function pointAlong(curve: readonly Vec3[], distance: number): Vec3 {
  let left = distance;
  for (let i = 0; i + 1 < curve.length; i++) {
    const span = vec3.distance(curve[i], curve[i + 1]);
    if (left <= span || i + 2 === curve.length) return vec3.lerp(curve[i], curve[i + 1], left / span);
    left -= span;
  }
  return curve[0];
}

if (process.argv[1] === join(import.meta.dirname, 'fitTentacle.ts')) {
  const { values } = parseArgs({
    options: { creature: { type: 'string', default: 'eaves_sovereign' }, poses: { type: 'string' } },
  });
  if (values.poses === undefined) throw new Error('要写 --poses，指向姿势文件');
  const definition = new Stage().definition(values.creature);
  const poses = JSON.parse(readFileSync(values.poses, 'utf8')) as Record<string, FitRequest>;
  const report = Object.entries(poses).map(([name, request]) => {
    const { channels, error } = fitTentacle(definition, request);
    const rounded = FITTED.map((channel) => [
      `${request.tentacle}.${channel}`,
      Math.round(channels[channel]),
    ]);
    return [name, { error: Number(error.toFixed(2)), pose: Object.fromEntries(rounded) as object }];
  });
  console.log(JSON.stringify(Object.fromEntries(report), undefined, 1));
}
