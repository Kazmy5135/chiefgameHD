import type { Accessor, Document, Mesh, Node, Primitive } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
import { boundingSphere } from '../../src/engine/assets/geometry.ts';

/** 没指定偏差时，三级各取模型半径的这个比例。2 米大的怪约为 4、12、30 毫米。 */
const DEFAULT_ERRORS = [0.002, 0.006, 0.016];
/** 法线和两套 UV 在减面时的分量：越大越舍不得动花纹和明暗。 */
const WEIGHTS = { NORMAL: 0.35, TEXCOORD_0: 0.2, TEXCOORD_1: 0.6 } as const;
/** 一级至少要省掉这么多三角形才值得留。 */
const MIN_SAVING = 0.15;

export interface GeneratedLod {
  readonly error: number;
  readonly meshes: ReadonlyMap<Mesh, Mesh>;
}

/** 建模软件没出低级别时，由最细一级减面得到。骨骼权重跟着留下的顶点走，不用重算。 */
export async function generateLods(document: Document, wanted?: readonly number[]): Promise<GeneratedLod[]> {
  await MeshoptSimplifier.ready;
  const meshes = document.getRoot().listMeshes();
  const errors = wanted ?? DEFAULT_ERRORS.map((ratio) => ratio * largestRadius(document));
  const lods: GeneratedLod[] = [];
  let previous = meshes.reduce((sum, mesh) => sum + indexCount(mesh), 0);
  for (const error of errors) {
    const coarser = new Map(meshes.map((mesh) => [mesh, simplifyMesh(document, mesh, error)]));
    const count = [...coarser.values()].reduce((sum, mesh) => sum + indexCount(mesh), 0);
    if (count > previous * (1 - MIN_SAVING)) {
      for (const mesh of coarser.values()) mesh.dispose();
      continue;
    }
    lods.push({ error, meshes: coarser });
    previous = count;
  }
  return lods;
}

function simplifyMesh(document: Document, source: Mesh, error: number): Mesh {
  const mesh = document.createMesh(source.getName());
  for (const primitive of source.listPrimitives()) {
    const indices = simplify(primitive, error);
    if (indices.length === 0) continue;
    const copy = document.createPrimitive().setMaterial(primitive.getMaterial());
    copy.setIndices(primitive.getIndices()!.clone().setArray(indices));
    // 顶点数据各级各存一份，后面压缩时会去掉用不到的
    for (const semantic of primitive.listSemantics()) {
      const attribute = primitive.getAttribute(semantic)!;
      copy.setAttribute(semantic, attribute.clone().setArray(attribute.getArray()!.slice()));
    }
    mesh.addPrimitive(copy);
  }
  return mesh;
}

function simplify(primitive: Primitive, error: number): Uint32Array<ArrayBuffer> {
  const positions = toFloats(primitive.getAttribute('POSITION')!);
  const count = positions.length / 3;
  const attributes = Object.entries(WEIGHTS).flatMap(([semantic, weight]) => {
    const accessor = primitive.getAttribute(semantic);
    return accessor ? [{ values: toFloats(accessor), size: accessor.getElementSize(), weight }] : [];
  });
  const stride = attributes.reduce((sum, { size }) => sum + size, 0);
  const packed = new Float32Array(count * stride);
  let offset = 0;
  for (const { values, size } of attributes) {
    for (let i = 0; i < values.length; i++)
      packed[Math.floor(i / size) * stride + offset + (i % size)] = values[i];
    offset += size;
  }
  const weights = attributes.flatMap(({ size, weight }) => Array.from({ length: size }, () => weight));
  const indices = new Uint32Array(primitive.getIndices()!.getArray()!);
  // Prune 去掉比偏差还小的零件，不然小铆钉会拖住减面
  const [result] = MeshoptSimplifier.simplifyWithAttributes(
    indices,
    positions,
    3,
    packed,
    stride,
    weights,
    null,
    0,
    error,
    ['ErrorAbsolute', 'Prune'],
  );
  return new Uint32Array(result);
}

/** 建筑拆成很多件时按最大的一件算。 */
function largestRadius(document: Document): number {
  const radii = document
    .getRoot()
    .listNodes()
    .flatMap((node: Node) => node.getMesh() ?? [])
    .map(
      (mesh) => boundingSphere(mesh.listPrimitives().map((p) => toFloats(p.getAttribute('POSITION')!)))[3],
    );
  if (radii.length === 0) throw new Error('模型里没有网格');
  return Math.max(...radii);
}

function indexCount(mesh: Mesh): number {
  return mesh.listPrimitives().reduce((sum, primitive) => sum + primitive.getIndices()!.getCount(), 0);
}

function toFloats(accessor: Accessor): Float32Array {
  const size = accessor.getElementSize();
  const values = new Float32Array(accessor.getCount() * size);
  const element: number[] = [];
  for (let i = 0; i < accessor.getCount(); i++) values.set(accessor.getElement(i, element), i * size);
  return values;
}
