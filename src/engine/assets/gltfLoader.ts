import {
  WebIO,
  type Accessor,
  type Animation,
  type Document,
  type Material,
  type Node,
} from '@gltf-transform/core';
import { ALL_EXTENSIONS, type EmissiveStrength } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import type { MaterialConfig } from '../render/materials/materialConfig.ts';
import { computeNormals, computeTangents } from './geometry.ts';
import type { AnimationChannel, AnimationClip, MeshPrimitive, ModelAsset, ModelNode, Skin } from './model.ts';

/** glTF 的自发光没有绝对单位，强度 1 当作这么多尼特。 */
const EMISSIVE_NITS = 100;
const TRIANGLES = 4;

/** 解析 GLB。支持多材质、蒙皮、动画、meshopt 压缩和量化；不支持形变目标。 */
export async function parseGlb(bytes: Uint8Array, name: string): Promise<ModelAsset> {
  await MeshoptDecoder.ready;
  const io = new WebIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  return convertDocument(await io.readBinary(bytes), name);
}

function convertDocument(document: Document, name: string): ModelAsset {
  const root = document.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene) throw new Error(`模型 ${name} 里没有场景`);

  const order: { node: Node; parent: number }[] = [];
  const visit = (node: Node, parent: number): void => {
    const index = order.push({ node, parent }) - 1;
    for (const child of node.listChildren()) visit(child, index);
  };
  for (const node of scene.listChildren()) visit(node, -1);
  const indexOf = new Map(order.map(({ node }, index) => [node, index]));

  const materialNames = new Map(root.listMaterials().map((m, i) => [m, m.getName() || `material_${i}`]));
  const skins = root.listSkins();
  const nodes = order.map(({ node, parent }): ModelNode => {
    const skin = node.getSkin();
    return {
      name: node.getName(),
      parent,
      translation: node.getTranslation(),
      rotation: node.getRotation(),
      scale: node.getScale(),
      primitives: convertPrimitives(node, materialNames, name),
      skin: skin ? skins.indexOf(skin) : undefined,
    };
  });
  return {
    name,
    nodes,
    skins: skins.map((skin): Skin => ({
      joints: skin.listJoints().map((joint) => indexOf.get(joint)!),
      inverseBindMatrices: floats(skin.getInverseBindMatrices()!),
    })),
    clips: new Map(root.listAnimations().map((clip) => [clip.getName(), convertClip(clip, indexOf)])),
    materials: new Map([...materialNames].map(([material, key]) => [key, convertMaterial(material)])),
  };
}

function convertPrimitives(node: Node, names: ReadonlyMap<Material, string>, model: string): MeshPrimitive[] {
  const primitives = node.getMesh()?.listPrimitives() ?? [];
  return primitives.map((primitive) => {
    if (primitive.getMode() !== TRIANGLES) throw new Error(`模型 ${model} 有非三角形网格`);
    const positions = floats(primitive.getAttribute('POSITION')!);
    const count = positions.length / 3;
    const indices = primitive.getIndices()?.getArray() ?? Array.from({ length: count }, (_, i) => i);
    const triangles = new Uint32Array(indices);
    const read = (semantic: string): Float32Array<ArrayBuffer> | undefined => {
      const accessor = primitive.getAttribute(semantic);
      return accessor ? floats(accessor) : undefined;
    };
    const normals = read('NORMAL') ?? computeNormals(positions, triangles);
    const uvs = read('TEXCOORD_0') ?? new Float32Array(count * 2);
    const joints = primitive.getAttribute('JOINTS_0')?.getArray();
    const material = primitive.getMaterial();
    return {
      positions,
      normals,
      uvs,
      indices: triangles,
      tangents: read('TANGENT') ?? computeTangents(positions, normals, uvs, triangles),
      colors: withAlpha(read('COLOR_0'), count),
      joints: joints ? new Uint16Array(joints) : undefined,
      weights: read('WEIGHTS_0'),
      material: (material && names.get(material)) ?? 'default',
    };
  });
}

/** 归一化整数也展开成浮点。 */
function floats(accessor: Accessor): Float32Array<ArrayBuffer> {
  const size = accessor.getElementSize();
  const values = new Float32Array(accessor.getCount() * size);
  const element: number[] = [];
  for (let i = 0; i < accessor.getCount(); i++) values.set(accessor.getElement(i, element), i * size);
  return values;
}

function withAlpha(colors: Float32Array | undefined, count: number): Float32Array | undefined {
  if (!colors || colors.length === count * 4) return colors;
  return Float32Array.from({ length: count * 4 }, (_, i) =>
    i % 4 === 3 ? 1 : colors[(i >> 2) * 3 + (i % 4)],
  );
}

function convertClip(animation: Animation, indexOf: ReadonlyMap<Node, number>): AnimationClip {
  const channels = animation.listChannels().flatMap((channel): AnimationChannel[] => {
    const node = indexOf.get(channel.getTargetNode()!);
    const path = channel.getTargetPath();
    const sampler = channel.getSampler()!;
    const interpolation = sampler.getInterpolation();
    if (node === undefined || path === null || path === 'weights') return [];
    if (interpolation === 'CUBICSPLINE') {
      throw new Error(`动画 ${animation.getName()} 用了三次样条，导出时请选线性采样`);
    }
    const [times, values] = [floats(sampler.getInput()!), floats(sampler.getOutput()!)];
    return [{ node, path, interpolation, times, values }];
  });
  const duration = Math.max(0, ...channels.map(({ times }) => times[times.length - 1]));
  return { name: animation.getName(), duration, channels };
}

function convertMaterial(material: Material): MaterialConfig {
  const [r, g, b, opacity] = material.getBaseColorFactor();
  const strength =
    material.getExtension<EmissiveStrength>('KHR_materials_emissive_strength')?.getEmissiveStrength() ?? 1;
  const [er, eg, eb] = material.getEmissiveFactor().map((value) => value * strength * EMISSIVE_NITS);
  const textures = {
    baseColorMap: material.getBaseColorTexture(),
    normalMap: material.getNormalTexture(),
    ormMap: material.getMetallicRoughnessTexture(),
    emissiveMap: material.getEmissiveTexture(),
  };
  return {
    model: 'standard',
    params: {
      baseColor: [r, g, b],
      opacity,
      emissive: [er, eg, eb],
      roughness: material.getRoughnessFactor(),
      metallic: material.getMetallicFactor(),
      normalStrength: material.getNormalScale(),
    },
    textures: Object.fromEntries(
      Object.entries(textures).flatMap(([slot, texture]) => {
        const image = texture?.getImage();
        return image ? [[slot, new Blob([new Uint8Array(image)], { type: texture!.getMimeType() })]] : [];
      }),
    ),
    defines: {},
    alphaMode: ({ OPAQUE: 'opaque', MASK: 'mask', BLEND: 'blend' } as const)[material.getAlphaMode()],
    doubleSided: material.getDoubleSided(),
    average: { albedo: [r, g, b], emissive: [er, eg, eb] },
  };
}
