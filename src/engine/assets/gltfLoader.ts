import {
  WebIO,
  type Accessor,
  type Animation,
  type Document,
  type Material,
  type Mesh,
  type Node,
  type Texture,
  type TextureInfo,
} from '@gltf-transform/core';
import { ALL_EXTENSIONS, type EmissiveStrength } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { z } from 'zod';
import type { MaterialConfig } from '../render/materials/materialConfig.ts';
import { computeNormals, computeTangents } from './geometry.ts';
import type {
  AnimationChannel,
  AnimationClip,
  BakedMaps,
  MeshPrimitive,
  ModelAsset,
  ModelLod,
  ModelNode,
  Skin,
} from './model.ts';

/** glTF 的自发光没有绝对单位，强度 1 当作这么多尼特。 */
const EMISSIVE_NITS = 100;
const TRIANGLES = 4;
/** 用第二套 UV 的贴图是随模型烘的。 */
const ATLAS_TEXCOORD = 1;
/** 写在低级别节点的 extras.lod 里，见 docs/ARCHITECTURE.md「模型分级」。 */
const lodExtras = z.object({ lod: z.object({ level: z.int().positive(), error: z.number().positive() }) });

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
    for (const child of node.listChildren()) if (!readLod(child)) visit(child, index);
  };
  for (const node of scene.listChildren()) visit(node, -1);
  const indexOf = new Map(order.map(({ node }, index) => [node, index]));

  const materialNames = new Map(root.listMaterials().map((m, i) => [m, m.getName() || `material_${i}`]));
  const skins = root.listSkins();
  const images = new ImageStore();
  const baked = [...materialNames].flatMap(([material, key]): [string, BakedMaps][] => {
    const maps = convertBakedMaps(material, images, `模型 ${name} 的材质 ${key}`);
    return maps ? [[key, maps]] : [];
  });
  const meshes = new MeshStore(materialNames, name);
  const nodes = order.map(({ node, parent }): ModelNode => {
    const skin = node.getSkin();
    return {
      name: node.getName(),
      parent,
      translation: node.getTranslation(),
      rotation: node.getRotation(),
      scale: node.getScale(),
      primitives: meshes.get(node.getMesh()),
      lods: convertLods(node, meshes),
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
    materials: new Map([...materialNames].map(([material, key]) => [key, convertMaterial(material, images)])),
    baked: new Map(baked),
  };
}

function readLod(node: Node): { level: number; error: number } | undefined {
  return lodExtras.safeParse(node.getExtras()).data?.lod;
}

/** 低级别是最细那个节点的子节点，位置和它重合。 */
function convertLods(node: Node, meshes: MeshStore): ModelLod[] {
  return node
    .listChildren()
    .flatMap((child) => {
      const lod = readLod(child);
      return lod ? [{ ...lod, primitives: meshes.get(child.getMesh()) }] : [];
    })
    .sort((a, b) => a.level - b.level)
    .map(({ error, primitives }) => ({ error, primitives }));
}

/** 同一个网格只转换一次：多个节点共用时显存里只有一份，还能合批。 */
class MeshStore {
  private readonly names: ReadonlyMap<Material, string>;
  private readonly model: string;
  private readonly converted = new Map<Mesh, readonly MeshPrimitive[]>();

  constructor(names: ReadonlyMap<Material, string>, model: string) {
    this.names = names;
    this.model = model;
  }

  get(mesh: Mesh | null): readonly MeshPrimitive[] {
    if (!mesh) return [];
    let primitives = this.converted.get(mesh);
    if (!primitives) {
      primitives = convertPrimitives(mesh, this.names, this.model);
      this.converted.set(mesh, primitives);
    }
    return primitives;
  }
}

function convertPrimitives(mesh: Mesh, names: ReadonlyMap<Material, string>, model: string): MeshPrimitive[] {
  return mesh.listPrimitives().map((primitive) => {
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
      atlasUvs: read(`TEXCOORD_${ATLAS_TEXCOORD}`),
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

/** 同一张图只包一次：几个材质共用一张图集时，显存里也只有一份。 */
class ImageStore {
  private readonly blobs = new Map<Texture, Blob>();

  get(texture: Texture | null): Blob | undefined {
    const image = texture?.getImage();
    if (!texture || !image) return undefined;
    let blob = this.blobs.get(texture);
    if (!blob) {
      blob = new Blob([new Uint8Array(image)], { type: texture.getMimeType() });
      this.blobs.set(texture, blob);
    }
    return blob;
  }
}

/** 法线放在 normalTexture，遮罩放在 occlusionTexture，都用第二套 UV。 */
function convertBakedMaps(material: Material, images: ImageStore, label: string): BakedMaps | undefined {
  const onAtlas = (info: TextureInfo | null): boolean => info?.getTexCoord() === ATLAS_TEXCOORD;
  const normal = onAtlas(material.getNormalTextureInfo()) && images.get(material.getNormalTexture());
  const masks = onAtlas(material.getOcclusionTextureInfo()) && images.get(material.getOcclusionTexture());
  if (normal && masks) return { normal, masks };
  if (normal || masks) throw new Error(`${label} 的烘焙贴图不全：法线和遮罩要一起给`);
  return undefined;
}

function convertMaterial(material: Material, images: ImageStore): MaterialConfig {
  const [r, g, b, opacity] = material.getBaseColorFactor();
  const strength =
    material.getExtension<EmissiveStrength>('KHR_materials_emissive_strength')?.getEmissiveStrength() ?? 1;
  const [er, eg, eb] = material.getEmissiveFactor().map((value) => value * strength * EMISSIVE_NITS);
  const textures = {
    baseColorMap: material.getBaseColorTexture(),
    normalMap:
      material.getNormalTextureInfo()?.getTexCoord() === ATLAS_TEXCOORD ? null : material.getNormalTexture(),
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
        const image = images.get(texture);
        return image ? [[slot, image]] : [];
      }),
    ),
    defines: {},
    alphaMode: ({ OPAQUE: 'opaque', MASK: 'mask', BLEND: 'blend' } as const)[material.getAlphaMode()],
    doubleSided: material.getDoubleSided(),
    average: { albedo: [r, g, b], emissive: [er, eg, eb] },
  };
}
