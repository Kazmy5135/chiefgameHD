import type { HistoryTextures, RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';

/** 平时当前帧占这么多；越小越稳，拖影越明显。 */
const CURRENT_WEIGHT = 0.07;

/** 上一帧抗锯齿后的颜色，也是共享资源 previousHdr。 */
export function createTemporalHistory(graph: RenderGraph): HistoryTextures {
  return graph.history('engine.temporal', { format: 'rgba16float', size: 'full' });
}

export function addTemporal(graph: RenderGraph, frame: FrameContext, history: HistoryTextures): void {
  const { hdr, motion } = frame.targets;
  const isAccumulating = frame.accumulation !== undefined;
  const weight = isAccumulating ? 1 / (frame.accumulation + 1) : CURRENT_WEIGHT;
  graph.compute({
    name: 'engine.temporal',
    shader: { path: 'engine/render/shaders/temporal.wgsl', defines: { ACCUMULATE: isAccumulating } },
    bindings: {
      params: { currentWeight: history.valid ? weight : 1 },
      current: hdr,
      history: history.previous,
      output: history.current,
      gMotion: motion,
    },
    dispatch: { over: history.current },
  });
  frame.targets.hdr = history.current;
}
