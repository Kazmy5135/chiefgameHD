import type { GraphBuffer, RenderGraph } from '../../graph/index.ts';
import type { View } from '../view.ts';

/** 与 light_types.wgsl 的 CLUSTER_COUNT_* 一致；每簇两个 vec4u。 */
const CLUSTER_COUNT = 16 * 9 * 24;
const BYTES_PER_CLUSTER = 32;

/** 按这个视角把灯分到各簇，返回每簇的掩码。 */
export function addClusters(
  graph: RenderGraph,
  { projection, frameGroup }: View,
  lights: GPUBuffer,
  lightCount: number,
): GraphBuffer {
  const clusters = graph.buffer('clusters', CLUSTER_COUNT * BYTES_PER_CLUSTER);
  graph.compute({
    name: 'engine.clusters',
    frameGroup,
    shader: { path: 'engine/render/shaders/cluster_lights.wgsl' },
    bindings: {
      params: { lightCount, projectionScale: [projection[0], projection[5]] },
      lights,
      output: clusters,
    },
    dispatch: { groups: [1, 1, 24] },
  });
  return clusters;
}
