import type { GraphTexture, RenderGraph } from '#engine';
import type { OcclusionQuality } from '../quality.ts';

const SHADERS = 'plugins/lighting-gi/shaders/occlusion';
const DIVISOR = 2;

/** 环境遮蔽：半分辨率算，保边放大。返回全分辨率的 0（全挡）到 1。 */
export function addAmbientOcclusion(
  graph: RenderGraph,
  { slices, steps, radius }: OcclusionQuality,
): GraphTexture {
  const traced = graph.texture('gi.occlusionTraced', { format: 'r8unorm', size: 'half' });
  graph.compute({
    name: 'gi.occlusion',
    shader: {
      path: `${SHADERS}/trace.wgsl`,
      defines: { SLICES: slices, STEPS: steps, DIVISOR },
    },
    bindings: { params: { radius }, output: traced },
    dispatch: { over: traced },
  });
  const output = graph.texture('gi.occlusionResolved', { format: 'r8unorm', size: 'full' });
  graph.compute({
    name: 'gi.occlusionResolve',
    shader: { path: `${SHADERS}/resolve.wgsl`, defines: { DIVISOR } },
    bindings: { source: traced, output },
    dispatch: { over: output },
  });
  return output;
}
