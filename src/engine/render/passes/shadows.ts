import type { GraphTextureView, RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';
import { computeCascades, SUN_CASCADES } from '../sunCascades.ts';
import type { View } from '../view.ts';

/** 正交投影的深度是线性的，16 位在 250 米里能分辨 4 毫米；省一半显存，见架构文档「显存」。 */
const SUN_FORMAT: GPUTextureFormat = 'depth16unorm';

export function addSunShadows(graph: RenderGraph, frame: FrameContext, size: number): void {
  const map = graph.texture('sunShadowMap', { format: SUN_FORMAT, size: [size, size], layers: SUN_CASCADES });
  const cascades = computeCascades(frame.view, frame.weather.state.sunDirection, size);
  cascades.forEach(({ camera }, layer) => {
    const target = map.view({ layer });
    drawShadowLayer(graph, frame, { name: 'engine.sunShadow', target, view: frame.createView(camera) });
  });
  graph.shared.sunShadowMap = map;
  graph.shared.sunShadow = {
    matrices: cascades.flatMap(({ matrix }) => [...matrix]),
    splits: cascades.map(({ split }) => split),
    texelSizes: cascades.map(({ texelSize }) => texelSize),
  };
}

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
