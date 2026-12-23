import type { HistoryTextures, RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';
import type { ViewSize } from '../view.ts';

/** 平时当前帧占这么多；越小越稳，拖影越明显。 */
const CURRENT_WEIGHT = 0.07;

/**
 * 上一帧抗锯齿后的颜色，也是共享资源 previousHdr。按输出的尺寸存：内部分辨率低时，靠每帧错开的采样攒出细节；
 * 分辨率变了它仍然有效，画面不跳。
 */
export function createTemporalHistory(graph: RenderGraph, { width, height }: ViewSize): HistoryTextures {
  return graph.history('engine.temporal', { format: 'rgba16float', size: [width, height] });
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
