import type { MeshPrimitive, ModelAsset, ModelNode, Triple } from '#engine';
import type { z } from 'zod';
import { DEGREES } from '../math/scalar.ts';
import { orientation, quat, rotate, type Vec3, vec3 } from '../math/vector.ts';
import { isLeft, mirrorName } from '../rig/mirror.ts';
import type { blockoutSchema, BlockoutShape } from './blockoutSchema.ts';
import { MeshBuilder } from './meshBuilder.ts';

type Blockout = z.output<typeof blockoutSchema>;
type Bone = Blockout['bones'][string];

export function buildBlockout({ name, bones }: Blockout): ModelAsset {
  const all = expand(bones);
  const indices = new Map([...all.keys()].map((bone, index) => [bone, index]));
  const nodes = [...all].map(([boneName, bone], index): ModelNode => {
    const parent = bone.parent === undefined ? -1 : indices.get(bone.parent);
    if (parent === undefined || parent >= index) {
      throw new Error(`方块骨架 ${name} 的 ${boneName}：父骨头 ${bone.parent} 不存在或写在了后面`);
    }
    const origin = bone.parent === undefined ? [0, 0, 0] : all.get(bone.parent)!.at;
    return {
      name: boneName,
      parent,
      translation: vec3.sub(bone.at, origin),
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
      primitives: bone.shapes.length > 0 ? [buildPrimitive(bone)] : [],
    };
  });
  return { name, nodes, skins: [], clips: new Map() };
}

/** 右侧紧跟着左侧生成，父在前子在后的顺序不变。 */
function expand(bones: Blockout['bones']): Map<string, Bone> {
  const result = new Map<string, Bone>();
  for (const [name, bone] of Object.entries(bones)) {
    result.set(name, bone);
    const other = mirrorName(name);
    if (!isLeft(name) || other in bones) continue;
    result.set(other, {
      ...bone,
      parent: bone.parent === undefined ? undefined : mirrorName(bone.parent),
      at: flip(bone.at),
      shapes: bone.shapes.map(flipShape),
    });
  }
  return result;
}

const flip = ([x, y, z]: Readonly<Triple>): Triple => [-x, y, z];

function flipShape(shape: BlockoutShape): BlockoutShape {
  if (shape.kind === 'limb') return { ...shape, to: flip(shape.to) };
  if (shape.kind === 'dome') return { ...shape, center: flip(shape.center) };
  const [x, y, z] = shape.turn;
  return { ...shape, center: flip(shape.center), turn: [x, -y, -z] };
}

function buildPrimitive({ at, shapes, material }: Bone): MeshPrimitive {
  const mesh = new MeshBuilder();
  for (const shape of shapes) addShape(mesh, shape, at);
  return mesh.build(material);
}

const DOME_SIDES = 16;
const DOME_RINGS = 4;

function addShape(mesh: MeshBuilder, shape: BlockoutShape, at: Readonly<Vec3>): void {
  if (shape.kind === 'box') {
    const [x, y, z] = vec3.scale(shape.size, 0.5);
    const [turnX, turnY, turnZ] = shape.turn.map((angle) => angle * DEGREES);
    const turn = quat.fromEuler(turnX, turnY, turnZ, 'xyz');
    const ring = (height: number): Vec3[] =>
      [
        [x, height, z],
        [x, height, -z],
        [-x, height, -z],
        [-x, height, z],
      ].map((point) => vec3.add(rotate(point, turn), shape.center));
    mesh.addLoft([ring(-y), ring(y)]);
  } else if (shape.kind === 'dome') {
    const rings = Array.from({ length: DOME_RINGS }, (_, i) => {
      const angle = (i / DOME_RINGS) * (Math.PI / 2);
      return circle(shape.radius * Math.cos(angle), DOME_SIDES).map(([x, , z]) =>
        vec3.add([x, shape.height * Math.sin(angle), z], shape.center),
      );
    });
    mesh.addLoft(rings);
  } else {
    const along = vec3.sub(shape.to, at as Vec3);
    const rotation = orientation(vec3.normalize(along), [0, 0, 1]);
    const ring = (radius: number, offset: Readonly<Vec3>): Vec3[] =>
      circle(radius, shape.sides).map((point) => vec3.add(rotate(point, rotation), offset as Vec3));
    mesh.addLoft([ring(shape.radius, [0, 0, 0]), ring(shape.tip, along)]);
  }
}

/** 从上往下看顺时针，和 addLoft 要的一致。 */
function circle(radius: number, sides: number): Vec3[] {
  return Array.from({ length: sides }, (_, i) => {
    const angle = (i / sides) * 2 * Math.PI;
    return [radius * Math.cos(angle), 0, -radius * Math.sin(angle)];
  });
}
