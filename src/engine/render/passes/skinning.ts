import { BindGroup } from '../../gpu/bindLayout.ts';
import type { ComputeBatchContext, RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';
import type { MeshBuffers } from '../meshBuffers.ts';
import type { RenderPrimitive, SkinnedMesh } from '../renderPrimitive.ts';

const WORKGROUP = 64;

/** 往第几份位置里写。 */
type Target = 0 | 1;

interface SkinningJob {
  readonly mesh: MeshBuffers;
  readonly skinned: SkinnedMesh;
  readonly target: Target;
}

/** 每个蒙皮实例写出模型空间的顶点。 */
export function addSkinning(
  graph: RenderGraph,
  { device, frameIndex }: FrameContext,
  primitives: readonly RenderPrimitive[],
): void {
  const palettes = new Set(primitives.flatMap(({ skinned }) => (skinned ? [skinned.palette] : [])));
  for (const { buffer, matrices } of palettes) device.queue.writeBuffer(buffer, 0, matrices);

  const jobs: SkinningJob[] = [];
  for (const { mesh, skinned } of primitives) {
    if (!skinned) continue;
    skinned.current = other(skinned.current);
    jobs.push({ mesh, skinned, target: skinned.current });
    // 刚出现或刚换到这一级：另一份是旧的，也补成现在的姿势，免得算出一段假的运动
    if (skinned.lastFrame !== frameIndex - 1) jobs.push({ mesh, skinned, target: other(skinned.current) });
    skinned.lastFrame = frameIndex;
  }
  if (jobs.length === 0) return;
  graph.computeBatch({
    name: 'engine.skinning',
    shader: { path: 'engine/render/shaders/skinning.wgsl' },
    dispatch: (context) => {
      for (const job of jobs) {
        context.encoder.setBindGroup(BindGroup.pass, groupOf(job, context));
        context.encoder.dispatchWorkgroups(Math.ceil(job.mesh.vertexCount / WORKGROUP));
      }
    },
  });
}

function other(target: Target): Target {
  return target === 0 ? 1 : 0;
}

interface KnownGroups {
  readonly layout: GPUBindGroupLayout;
  readonly groups: Partial<Record<Target, GPUBindGroup>>;
}

/** 绑的缓冲从头到尾不换，两份位置各建一个组就够了。 */
const knownGroups = new WeakMap<SkinnedMesh, KnownGroups>();

function groupOf({ mesh, skinned, target }: SkinningJob, context: ComputeBatchContext): GPUBindGroup {
  let known = knownGroups.get(skinned);
  if (known?.layout !== context.layout) {
    known = { layout: context.layout, groups: {} };
    knownGroups.set(skinned, known);
  }
  return (known.groups[target] ??= context.createGroup({
    sourcePositions: mesh.buffers.positions,
    sourceAttributes: mesh.buffers.attributes,
    skinVertices: mesh.skin!,
    palette: skinned.palette.buffer,
    positions: skinned.positions[target],
    attributes: skinned.attributes,
  }));
}
