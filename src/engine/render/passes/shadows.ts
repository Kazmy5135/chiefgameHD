import type { GraphTextureView, RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';
import type { View } from '../view.ts';

export interface ShadowLayer {
  /** 显示在耗时表里的名字。 */
  readonly name: string;
  readonly target: GraphTextureView;
  readonly view: View;
}

export function drawShadowLayer(
  graph: RenderGraph,
  frame: FrameContext,
  { name, target, view }: ShadowLayer,
): void {
  graph.raster({
    name,
    shader: frame.scene.shaderFor('depth'),
    color: [],
    depth: { target, clear: 0 },
    frameGroup: view.frameGroup,
    draw: (context) => frame.scene.draw(context, { pass: 'depth', view }),
  });
}
