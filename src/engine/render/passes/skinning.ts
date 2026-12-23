import type { RenderGraph } from '../../graph/index.ts';
import type { RenderPrimitive } from '../renderPrimitive.ts';

const WORKGROUP = 64;

/** 每个蒙皮实例一次计算，写出模型空间的顶点。 */
export function addSkinning(
  graph: RenderGraph,
  device: GPUDevice,
  primitives: readonly RenderPrimitive[],
): void {
  for (const { mesh, skinned } of primitives) {
    if (!skinned || !mesh.skin) continue;
    skinned.current = skinned.current === 0 ? 1 : 0;
    device.queue.writeBuffer(skinned.paletteBuffer, 0, skinned.palette);
    graph.compute({
      name: 'engine.skinning',
      shader: { path: 'engine/render/shaders/skinning.wgsl' },
      bindings: {
        params: { vertexCount: mesh.vertexCount },
        sourcePositions: mesh.positions,
        sourceAttributes: mesh.attributes,
        skinVertices: mesh.skin,
        palette: skinned.paletteBuffer,
        positions: skinned.positions[skinned.current],
        attributes: skinned.attributes,
      },
      dispatch: { groups: [Math.ceil(mesh.vertexCount / WORKGROUP), 1, 1] },
    });
  }
}
