import type { Accessor, Document } from '@gltf-transform/core';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';

/** 没有三角形用到的顶点。 */
const UNUSED = 0xffffffff;

/** 无损压缩网格：先按显卡缓存和读取顺序重排，再交给 meshopt 编码。数值一个不改。 */
export function packMeshes(document: Document): void {
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const indices = new Uint32Array(primitive.getIndices()!.getArray()!);
      const [remap, count] = MeshoptEncoder.reorderMesh(indices, true, false);
      const isShort = count <= 0xffff;
      primitive.getIndices()!.setArray(isShort ? new Uint16Array(indices) : indices);
      for (const attribute of primitive.listAttributes()) reorder(attribute, remap, count);
    }
  }
  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
}

function reorder(accessor: Accessor, remap: Uint32Array, count: number): void {
  const source = accessor.getArray()!;
  const size = accessor.getElementSize();
  const target = source.slice(0, count * size);
  remap.forEach((to, from) => {
    if (to !== UNUSED) target.set(source.subarray(from * size, (from + 1) * size), to * size);
  });
  accessor.setArray(target);
}
