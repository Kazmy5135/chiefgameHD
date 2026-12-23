import type { ModelAsset } from '#engine';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { rotate } from '../../src/plugins/creatures/math/vector.ts';
import { type Color, Rasterizer } from './rasterizer.ts';
import type { Framing } from './scenes.ts';
import type { Stage } from './stage.ts';

const COLORS: Readonly<Record<string, Color>> = {
  iron: [92, 88, 92],
  horn: [120, 74, 58],
  pale: [205, 160, 148],
  brass: [170, 128, 60],
  glow: [255, 176, 74],
  hide: [96, 74, 92],
  copper: [168, 96, 62],
  rust: [142, 84, 66],
  wood: [104, 82, 64],
  flesh: [178, 60, 62],
};
const EMBER: Color = [86, 62, 54];
const WHITE_HOT: Color = [255, 246, 226];
const HUNTER: Color = [60, 110, 170];
const HURT: Color = [215, 60, 45];
const WARNING: Color = [230, 150, 40];
const FLOOR: Color = [196, 196, 200];
const STONE: Color = [120, 90, 70];
const RAIN: Color = [150, 160, 190];

export interface Shot extends Framing {
  readonly width: number;
  readonly height: number;
}

export function drawStage(stage: Stage, { width, height, eye, target, fov }: Shot): Rasterizer {
  const canvas = new Rasterizer(width, height, eye, target, fov);
  const reach = Math.hypot(eye[0] - target[0], eye[2] - target[2]);
  drawFloor(canvas, stage, target, Math.max(8, Math.ceil(reach / 2)));
  for (const creature of stage.simulation.creatures.values()) {
    drawCreature(canvas, creature, stage.models.get(creature.definition.path.replace('creatures/', ''))!);
    for (const { from, to, radius } of creature.warnings()) {
      canvas.circle([from[0], from[1] + 0.02, from[2]], radius, WARNING);
      canvas.circle([to[0], to[1] + 0.02, to[2]], radius, WARNING);
    }
    for (const { position, radius } of creature.hits()) canvas.circle(position, radius, HURT);
  }
  for (const { min, max } of stage.scene ? [] : stage.world.shelters) drawBox(canvas, min, max);
  for (const outline of stage.scene?.outlines ?? []) {
    outline.slice(1).forEach((point, i) => canvas.line(outline[i], point, STONE, 3));
  }
  for (const { position, height } of stage.hunters) drawHunter(canvas, position, height);
  return canvas;
}

function drawFloor(canvas: Rasterizer, stage: Stage, [cx, , cz]: readonly number[], extent: number): void {
  const color = stage.world.rain > 0.15 ? RAIN : FLOOR;
  const at = (x: number, z: number): number[] => stage.world.ground.project([x, 0, z]).position;
  const [x0, z0] = [Math.round(cx), Math.round(cz)];
  for (let i = -extent; i <= extent; i++) {
    for (let j = -extent; j < extent; j++) {
      canvas.line(at(x0 + i, z0 + j), at(x0 + i, z0 + j + 1), color);
      canvas.line(at(x0 + j, z0 + i), at(x0 + j + 1, z0 + i), color);
    }
  }
}

/** 会发光的部位，亮度跟着名叫 glow 的特效；六成是平常的黄，再往上烧白。 */
function glowColor(strength: number): Color {
  const [from, to, share] =
    strength < 0.6 ? [EMBER, COLORS.glow, strength / 0.6] : [COLORS.glow, WHITE_HOT, (strength - 0.6) / 0.4];
  return from.map((value, i) => value + (to[i] - value) * share) as unknown as Color;
}

/** 每根骨头上的光有多亮：看挂在它身上、名字带 glow 的特效。 */
function glowing({ emitters, definition }: Creature): Map<string, number> {
  return new Map(
    [...emitters]
      .filter(([name]) => name.includes('glow'))
      .map(([name, strength]) => [definition.config.emitters[name].bone, strength]),
  );
}

function drawCreature(canvas: Rasterizer, creature: Creature, model: ModelAsset): void {
  const { pose } = creature;
  const lights = glowing(creature);
  const colorOf = (material: string, bone: number): Color => {
    const light = lights.get(pose.skeleton.names[bone]);
    if (material === 'glow') return glowColor(light ?? 0.6);
    // 平时是肉色，光从里面透出来才发亮。
    if (material === 'seam') return light === undefined ? COLORS.flesh : glowColor(0.35 + light * 0.4);
    return COLORS[material] ?? COLORS.iron;
  };
  model.nodes.forEach(({ primitives }, bone) => {
    for (const { positions, indices, material } of primitives) {
      const color = colorOf(material, bone);
      const corners = Array.from(indices, (index) => {
        const world = rotate(
          Array.from(positions.subarray(index * 3, index * 3 + 3), (value) => value * pose.worldScale[bone]),
          pose.worldRotation[bone],
        );
        return world.map((value, axis) => value + pose.worldPosition[bone][axis]);
      });
      for (let i = 0; i < corners.length; i += 3) {
        canvas.triangle(corners[i], corners[i + 1], corners[i + 2], color);
      }
    }
  });
}

function drawHunter(canvas: Rasterizer, [x, y, z]: readonly number[], height: number): void {
  for (let i = 0; i < 8; i++) {
    const corner = (step: number, level: number): number[] => {
      const angle = (step / 8) * 2 * Math.PI;
      return [x + 0.28 * Math.cos(angle), y + level * height, z + 0.28 * Math.sin(angle)];
    };
    canvas.triangle(corner(i, 0), corner(i + 1, 0), corner(i + 1, 1), HUNTER);
    canvas.triangle(corner(i, 0), corner(i + 1, 1), corner(i, 1), HUNTER);
    canvas.triangle([x, y + height, z], corner(i, 1), corner(i + 1, 1), HUNTER);
  }
}

function drawBox(canvas: Rasterizer, min: readonly number[], max: readonly number[]): void {
  const corner = (i: number): number[] => [0, 1, 2].map((axis) => ((i >> axis) & 1 ? max[axis] : min[axis]));
  for (let i = 0; i < 8; i++) {
    for (const bit of [1, 2, 4]) if (!(i & bit)) canvas.line(corner(i), corner(i | bit), STONE, 2);
  }
}
