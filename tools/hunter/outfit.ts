import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mat4 } from 'wgpu-matrix';
import type { ContentLibrary, ModelAsset } from '#engine';
import { z } from 'zod';
import { computeGlobals, createRestPose } from '../../src/engine/animation/pose.ts';
import { parseGlb } from '../../src/engine/assets/gltfLoader.ts';
import { rotation, triple } from '../../src/engine/index.ts';
import { mapModel, type Pose, Retarget, type Rig } from '../../src/plugins/creatures/kit.ts';

const part = z.object({
  components: z.object({
    Attachment: z.object({ node: z.string() }).optional(),
    Transform: z.object({ position: triple.default([0, 0, 0]), rotation: rotation.optional() }).prefault({}),
    Model: z.object({ gltf: z.string() }),
  }),
});
const prefab = z.object({ children: z.array(part) });

type Mesh = ModelAsset['nodes'][number]['primitives'][number];
/** 三个角连着排，和它们的材质。 */
export type Draw = (corners: readonly number[][], material: string) => void;

/** 预制体里穿的、拿的正式模型，按姿态蒙皮成三角形，连拍图用。画最粗的一级，快。 */
export class Outfit {
  private readonly parts: readonly ((pose: Pose, draw: Draw) => void)[];

  private constructor(parts: Outfit['parts']) {
    this.parts = parts;
  }

  static async load(content: ContentLibrary, name: string, rig: Rig, assets: string): Promise<Outfit> {
    const { children } = content.load(`prefabs/hunters/${name}`, prefab);
    const models = new Map<string, ModelAsset>();
    for (const { components } of children) {
      const { gltf } = components.Model;
      if (!models.has(gltf)) models.set(gltf, await parseGlb(readFileSync(join(assets, gltf)), gltf));
    }
    return new Outfit(
      children.map(({ components: { Attachment: hung, Transform: place, Model } }) => {
        const model = models.get(Model.gltf)!;
        if (!hung) return worn(model, rig);
        const local = place.rotation ? mat4.fromQuat(place.rotation) : mat4.identity();
        mat4.setTranslation(local, place.position, local);
        return held(model, rig.skeleton.indexOf(hung.node), local);
      }),
    );
  }

  draw(pose: Pose, draw: Draw): void {
    for (const part of this.parts) part(pose, draw);
  }
}

function worn(model: ModelAsset, rig: Rig): (pose: Pose, draw: Draw) => void {
  const retarget = new Retarget(model, mapModel(rig, model), rig.skeleton);
  const globals = new Float32Array(model.nodes.length * 16);
  return (pose, draw) => {
    const local = createRestPose(model);
    retarget.write(pose, local);
    computeGlobals(model, local, globals);
    const origin = mat4.fromQuat(pose.originRotation);
    mat4.setTranslation(origin, pose.originPosition, origin);
    const place = (node: number): Float32Array =>
      mat4.multiply(origin, globals.subarray(node * 16, node * 16 + 16));
    model.nodes.forEach((node, i) => {
      const skin = node.skin === undefined ? undefined : model.skins[node.skin];
      const bones = skin
        ? skin.joints.map((joint, j) =>
            mat4.multiply(place(joint), skin.inverseBindMatrices.subarray(j * 16, j * 16 + 16)),
          )
        : [place(i)];
      for (const mesh of coarsest(node)) emit(mesh, bones, draw);
    });
  };
}

function held(model: ModelAsset, bone: number, local: Float32Array): (pose: Pose, draw: Draw) => void {
  const globals = new Float32Array(model.nodes.length * 16);
  computeGlobals(model, createRestPose(model), globals);
  return (pose, draw) => {
    const scale = pose.worldScale[bone];
    const at = mat4.scale(mat4.fromQuat(pose.worldRotation[bone]), [scale, scale, scale]);
    mat4.setTranslation(at, pose.worldPosition[bone], at);
    const base = mat4.multiply(at, local);
    model.nodes.forEach((node, i) => {
      const place = mat4.multiply(base, globals.subarray(i * 16, i * 16 + 16));
      for (const mesh of coarsest(node)) emit(mesh, [place], draw);
    });
  };
}

function coarsest({ primitives, lods = [] }: ModelAsset['nodes'][number]): readonly Mesh[] {
  return lods.filter((lod) => lod.primitives.length > 0).at(-1)?.primitives ?? primitives;
}

function emit(
  { positions, indices, joints, weights, material }: Mesh,
  bones: readonly Float32Array[],
  draw: Draw,
): void {
  const corners = Array.from(indices, (index) => {
    const point = positions.subarray(index * 3, index * 3 + 3);
    if (!joints || !weights) return apply(bones[0], point);
    const sum = [0, 0, 0];
    for (let k = index * 4; k < index * 4 + 4; k++) {
      if (weights[k] === 0) continue;
      apply(bones[joints[k]], point).forEach((value, axis) => (sum[axis] += value * weights[k]));
    }
    return sum;
  });
  draw(corners, material);
}

function apply(m: Float32Array, [x, y, z]: Float32Array): number[] {
  return [0, 1, 2].map((row) => m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row]);
}
