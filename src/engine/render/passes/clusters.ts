import type { RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';

/** 与 light_types.wgsl 的 CLUSTER_COUNT_* 一致；每簇两个 vec4u。 */
const CLUSTER_COUNT = 16 * 9 * 24;
const BYTES_PER_CLUSTER = 32;

export function addClusters(
  graph: RenderGraph,
  frame: FrameContext,
  lights: GPUBuffer,
  lightCount: number,
): void {
  const clusters = graph.buffer('clusters', CLUSTER_COUNT * BYTES_PER_CLUSTER);
  const { projection } = frame.view;
  graph.compute({
    name: 'engine.clusters',
    shader: { path: 'engine/render/shaders/cluster_lights.wgsl' },
    bindings: {
      params: { lightCount, projectionScale: [projection[0], projection[5]] },
      lights,
      output: clusters,
    },
    dispatch: { groups: [1, 1, 24] },
  });
  graph.shared.lights = lights;
  graph.shared.clusters = clusters;
}
