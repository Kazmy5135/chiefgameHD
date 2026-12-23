import type { GraphTexture, RenderGraph } from '../../graph/index.ts';

/** 调试面板选中的中间纹理。 */
export interface DebugViewOptions {
  readonly texture: string;
  readonly scale: number;
  readonly layer: number;
  readonly mip: number;
}

/** 用选中的纹理盖住画面；这一帧没有它就不画。 */
export function addDebugView(graph: RenderGraph, output: GraphTexture, options: DebugViewOptions): void {
  const image = graph.find(options.texture);
  if (!image) return;
  const { format, layers, dimension } = image.desc;
  const defines = {
    IS_DEPTH: format.startsWith('depth'),
    IS_VOLUME: dimension === '3d',
    IS_ARRAY: dimension === '2d' && layers > 1,
  };
  graph.fullscreen({
    name: 'debug.view',
    shader: { path: 'engine/render/shaders/debug_view.wgsl', defines },
    bindings: {
      image,
      params: { scale: options.scale, layer: Math.min(options.layer, layers - 1), mip: options.mip },
    },
    color: [{ target: output, clear: [0, 0, 0, 1] }],
  });
}
