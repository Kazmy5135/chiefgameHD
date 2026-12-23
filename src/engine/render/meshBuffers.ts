import { boundingSphere } from '../assets/geometry.ts';
import type { MeshPrimitive } from '../assets/model.ts';
import type { LodGroup } from './lod.ts';
import type { SkinnedMesh, SkinPalette } from './renderPrimitive.ts';

/** 除位置外的顶点数据：法线 snorm16x4、切线 snorm16x4、uv float32x2、颜色 unorm8x4、图集 uv unorm16x2。 */
const ATTRIBUTE_STRIDE = 32;
const POSITION_STRIDE = 12;

const POSITION_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: POSITION_STRIDE,
  attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }],
};

/** 只写深度时只读位置。 */
export const DEPTH_VERTEX_LAYOUT: readonly GPUVertexBufferLayout[] = [POSITION_LAYOUT];

/** 与 mesh_vertex.wgsl 的 MeshAttributes 对应：位置、属性、上一帧位置、静止姿势的位置和法线。 */
export const MESH_VERTEX_LAYOUT: readonly GPUVertexBufferLayout[] = [
  POSITION_LAYOUT,
  {
    arrayStride: ATTRIBUTE_STRIDE,
    attributes: [
      { shaderLocation: 1, offset: 0, format: 'snorm16x4' },
      { shaderLocation: 2, offset: 8, format: 'snorm16x4' },
      { shaderLocation: 3, offset: 16, format: 'float32x2' },
      { shaderLocation: 4, offset: 24, format: 'unorm8x4' },
      { shaderLocation: 8, offset: 28, format: 'unorm16x2' },
    ],
  },
  {
    arrayStride: POSITION_STRIDE,
    attributes: [{ shaderLocation: 5, offset: 0, format: 'float32x3' }],
  },
  {
    arrayStride: POSITION_STRIDE,
    attributes: [{ shaderLocation: 6, offset: 0, format: 'float32x3' }],
  },
  {
    arrayStride: ATTRIBUTE_STRIDE,
    attributes: [{ shaderLocation: 7, offset: 0, format: 'snorm16x4' }],
  },
];

export interface MeshBuffers {
  readonly positions: GPUBuffer;
  readonly attributes: GPUBuffer;
  readonly indices: GPUBuffer;
  readonly indexCount: number;
  readonly vertexCount: number;
  /** 骨头下标和权重，没有蒙皮时为空。 */
  readonly skin: GPUBuffer | undefined;
  /** 模型空间包围球 [x, y, z, 半径]。 */
  readonly bounds: Float32Array;
}

interface SkinOwner {
  readonly palettes: readonly SkinPalette[];
  readonly lodGroups: readonly LodGroup[];
}

/** 顶点数据上传一次，多处引用同一段网格时共用。 */
export class MeshUploader {
  private readonly device: GPUDevice;
  private readonly cache = new WeakMap<MeshPrimitive, MeshBuffers>();

  constructor(device: GPUDevice) {
    this.device = device;
  }

  upload(mesh: MeshPrimitive): MeshBuffers {
    const known = this.cache.get(mesh);
    if (known) return known;
    const source = GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE;
    const buffers: MeshBuffers = {
      positions: this.create(mesh.positions, source),
      attributes: this.create(packAttributes(mesh), source),
      indices: this.create(mesh.indices, GPUBufferUsage.INDEX),
      indexCount: mesh.indices.length,
      vertexCount: mesh.positions.length / 3,
      skin: mesh.joints && this.create(packSkin(mesh), GPUBufferUsage.STORAGE),
      bounds: boundingSphere([mesh.positions]),
    };
    this.cache.set(mesh, buffers);
    return buffers;
  }

  createPalette(skin: number, jointCount: number): SkinPalette {
    const matrices = new Float32Array(jointCount * 16);
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    return { skin, matrices, buffer: this.device.createBuffer({ size: matrices.byteLength, usage }) };
  }

  createSkinned(mesh: MeshBuffers, palette: SkinPalette): SkinnedMesh {
    const usage = GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE;
    const positions = (): GPUBuffer =>
      this.device.createBuffer({ size: mesh.vertexCount * POSITION_STRIDE, usage });
    return {
      palette,
      positions: [positions(), positions()],
      attributes: this.device.createBuffer({ size: mesh.vertexCount * ATTRIBUTE_STRIDE, usage }),
      current: 0,
      lastFrame: undefined,
    };
  }

  private create(data: ArrayBufferView<ArrayBuffer>, usage: GPUBufferUsageFlags): GPUBuffer {
    const buffer = this.device.createBuffer({
      size: data.byteLength,
      usage: usage | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(buffer, 0, data);
    return buffer;
  }
}

/** 归还一个实例自己的蒙皮缓冲。网格本身各实例共用，留着。 */
export function releaseSkins({ palettes, lodGroups }: SkinOwner): void {
  for (const { buffer } of palettes) buffer.destroy();
  for (const { skinned } of lodGroups.flatMap(({ levels }) => levels.flatMap((level) => level.primitives))) {
    skinned?.attributes.destroy();
    for (const positions of skinned?.positions ?? []) positions.destroy();
  }
}

function packAttributes(mesh: MeshPrimitive): Uint8Array<ArrayBuffer> {
  const count = mesh.positions.length / 3;
  const bytes = new ArrayBuffer(count * ATTRIBUTE_STRIDE);
  const [shorts, floats, colors] = [new Int16Array(bytes), new Float32Array(bytes), new Uint8Array(bytes)];
  const ushorts = new Uint16Array(bytes);
  const snorm = (value: number): number => Math.round(Math.max(-1, Math.min(1, value)) * 32767);
  for (let i = 0; i < count; i++) {
    const start = i * ATTRIBUTE_STRIDE;
    for (let k = 0; k < 3; k++) shorts[start / 2 + k] = snorm(mesh.normals[i * 3 + k]);
    for (let k = 0; k < 4; k++) shorts[start / 2 + 4 + k] = snorm(mesh.tangents[i * 4 + k]);
    floats[start / 4 + 4] = mesh.uvs[i * 2];
    floats[start / 4 + 5] = mesh.uvs[i * 2 + 1];
    for (let k = 0; k < 4; k++) {
      colors[start + 24 + k] = Math.round((mesh.colors?.[i * 4 + k] ?? 1) * 255);
    }
    for (let k = 0; k < 2; k++) {
      ushorts[start / 2 + 14 + k] = Math.round(clamp01(mesh.atlasUvs?.[i * 2 + k] ?? 0) * 65535);
    }
  }
  return new Uint8Array(bytes);
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/** 与 skinning.wgsl 的 SkinVertex 对应：4 个 u16 下标 + 4 个 unorm16 权重。 */
function packSkin({ joints, weights }: MeshPrimitive): Uint16Array<ArrayBuffer> {
  if (!joints || !weights) throw new Error('蒙皮网格缺少骨头下标或权重');
  const packed = new Uint16Array(joints.length * 2);
  for (let i = 0; i < joints.length; i += 4) {
    packed.set(joints.subarray(i, i + 4), i * 2);
    const total = weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3] || 1;
    for (let k = 0; k < 4; k++) packed[i * 2 + 4 + k] = Math.round((weights[i + k] / total) * 65535);
  }
  return packed;
}
