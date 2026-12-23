import type { RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';
import type { RenderPrimitive } from '../renderPrimitive.ts';

const WORKGROUP = 64;

/** 每个蒙皮实例一次计算，写出模型空间的顶点。 */
export function addSkinning(
  graph: RenderGraph,
  { device, frameIndex }: FrameContext,
  primitives: readonly RenderPrimitive[],
): void {
  const palettes = new Set(primitives.flatMap(({ skinned }) => (skinned ? [skinned.palette] : [])));
  for (const { buffer, matrices } of palettes) device.queue.writeBuffer(buffer, 0, matrices);

  for (const { mesh, skinned } of primitives) {
    if (!skinned || !mesh.skin) continue;
    const { palette, positions, attributes } = skinned;
    const write = (target: 0 | 1): void => {
      graph.compute({
        name: 'engine.skinning',
        shader: { path: 'engine/render/shaders/skinning.wgsl' },
        bindings: {
          params: { vertexCount: mesh.vertexCount },
          sourcePositions: mesh.positions,
          sourceAttributes: mesh.attributes,
          skinVertices: mesh.skin!,
          palette: palette.buffer,
          positions: positions[target],
          attributes,
        },
        dispatch: { groups: [Math.ceil(mesh.vertexCount / WORKGROUP), 1, 1] },
      });
    };
    skinned.current = skinned.current === 0 ? 1 : 0;
    write(skinned.current);
    // 刚出现或刚换到这一级：另一份是旧的，也补成现在的姿势，免得算出一段假的运动
    if (skinned.lastFrame !== frameIndex - 1) write(skinned.current === 0 ? 1 : 0);
    skinned.lastFrame = frameIndex;
  }
}
