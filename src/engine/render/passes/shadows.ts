import type { GraphTexture, RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';
import type { EngineQuality } from '../quality.ts';
import { computeCascades, SUN_CASCADES } from '../sunCascades.ts';
import type { View } from '../view.ts';

/** 正交投影的深度是线性的，16 位在 250 米里能分辨 4 毫米；省一半显存，见架构文档「显存」。 */
const SUN_FORMAT: GPUTextureFormat = 'depth16unorm';
const LOCAL_FORMAT: GPUTextureFormat = 'depth32float';

export function addSunShadows(graph: RenderGraph, frame: FrameContext, size: number): void {
  const map = graph.texture('sunShadowMap', { format: SUN_FORMAT, size: [size, size], layers: SUN_CASCADES });
  const cascades = computeCascades(frame.view, frame.weather.state.sunDirection, size);
  const views = cascades.map(({ camera }) => frame.createView(camera));
  drawLayers(graph, frame, 'engine.sunShadow', map, views);
  graph.shared.sunShadowMap = map;
  graph.shared.sunShadow = {
    matrices: cascades.flatMap(({ matrix }) => [...matrix]),
    splits: cascades.map(({ split }) => split),
    texelSizes: cascades.map(({ texelSize }) => texelSize),
  };
}

export function addLocalShadows(
  graph: RenderGraph,
  frame: FrameContext,
  views: readonly View[],
  { localShadowSize: size, localShadowLayers: layers }: EngineQuality,
): void {
  const map = graph.texture('localShadowMap', { format: LOCAL_FORMAT, size: [size, size], layers });
  drawLayers(graph, frame, 'engine.localShadow', map, views);
  // 没有灯要阴影时也清一层，着色器才有东西可绑
  if (views.length === 0) clearLayer(graph, frame, map);
  graph.shared.localShadowMap = map;
}

function drawLayers(
  graph: RenderGraph,
  frame: FrameContext,
  name: string,
  map: GraphTexture,
  views: readonly View[],
): void {
  views.forEach((view, layer) => {
    graph.raster({
      name,
      shader: frame.scene.shaderFor('depth'),
      color: [],
      depth: { target: map.view({ layer }), clear: 0 },
      frameGroup: view.frameGroup,
      draw: (context) => frame.scene.draw(context, { pass: 'depth', view }),
    });
  });
}

function clearLayer(graph: RenderGraph, frame: FrameContext, map: GraphTexture): void {
  graph.raster({
    name: 'engine.localShadow',
    shader: frame.scene.shaderFor('depth'),
    color: [],
    depth: { target: map.view({ layer: 0 }), clear: 0 },
    draw: () => undefined,
  });
}
