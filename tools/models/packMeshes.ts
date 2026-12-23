import type { Accessor, Document } from '@gltf-transform/core';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';

/** 没有三角形用到的顶点。 */
const UNUSED = 0xffffffff;

/**
 * 各属性对齐到多细的格子。末尾几位只是计算误差，却最难压；取 2 的负幂，浮点数正好存得下。
 * 位置 0.06 毫米，米制 UV 0.12 毫米；法线、切线是 16 位整数，8 是 0.01 度，32 是 0.06 度。
 */
const GRIDS: Readonly<Record<string, { readonly float: number; readonly short?: number }>> = {
  POSITION: { float: 2 ** -14 },
  TEXCOORD_0: { float: 2 ** -13 },
  NORMAL: { float: 2 ** -12, short: 8 },
  TANGENT: { float: 2 ** -10, short: 32 },
};

/** 压缩网格：数值对齐到肉眼看不出的细格子，按显卡缓存和读取顺序重排，再交给 meshopt 编码。 */
export function packMeshes(document: Document): void {
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const indices = new Uint32Array(primitive.getIndices()!.getArray()!);
      const [remap, count] = MeshoptEncoder.reorderMesh(indices, true, false);
      const isShort = count <= 0xffff;
      primitive.getIndices()!.setArray(isShort ? new Uint16Array(indices) : indices);
      for (const semantic of primitive.listSemantics()) {
        const attribute = primitive.getAttribute(semantic)!;
        snap(attribute, semantic);
        reorder(attribute, remap, count);
      }
    }
  }
  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
}

function snap(accessor: Accessor, semantic: string): void {
  const values = accessor.getArray()!;
  const grids = GRIDS[semantic];
  const step = values instanceof Float32Array ? grids?.float : values instanceof Int16Array && grids?.short;
  if (!step) return;
  const largest = values instanceof Int16Array ? 32767 : Infinity;
  accessor.setArray(
    values.map((value) => Math.max(-largest, Math.min(largest, Math.round(value / step) * step))),
  );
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
