import type { RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';

const SHADER = 'engine/render/shaders/depth_pyramid.wgsl';

export function addDepthPyramid(graph: RenderGraph, frame: FrameContext): void {
  const mips = 1 + Math.floor(Math.log2(Math.max(graph.width, graph.height)));
  const pyramid = graph.texture('hzb', { format: 'r32float', size: 'full', mips });
  for (let mip = 0; mip < mips; mip++) {
    const output = pyramid.view({ mip });
    graph.compute({
      name: 'engine.depthPyramid',
      shader: { path: SHADER, defines: { FIRST: mip === 0 } },
      bindings: { output, source: mip === 0 ? frame.targets.depth : pyramid.view({ mip: mip - 1 }) },
      dispatch: { over: output },
    });
  }
  graph.shared.hzb = pyramid;
}
