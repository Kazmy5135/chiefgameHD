import type { GraphTexture, RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';

/** 布局见 docs/ARCHITECTURE.md 第 6 节，顺序与 mesh_gbuffer.wgsl 的输出一致。 */
const LAYERS = [
  ['gAlbedo', 'rgba8unorm-srgb'],
  ['gNormal', 'rg16snorm'],
  ['gMaterial', 'rgba8unorm'],
  ['gMotion', 'rg16float'],
  ['gEmissive', 'rg11b10ufloat'],
] as const satisfies readonly (readonly [string, GPUTextureFormat])[];

export function createDepth(graph: RenderGraph): GraphTexture {
  return graph.texture('gDepth', { format: 'depth32float', size: 'full' });
}

export function createMotion(graph: RenderGraph): GraphTexture {
  return graph.texture('gMotion', { format: 'rg16float', size: 'full' });
}

export function addGBuffer(graph: RenderGraph, frame: FrameContext): void {
  const { depth, motion } = frame.targets;
  const layers = LAYERS.map(([name, format]) =>
    name === 'gMotion' ? motion : graph.texture(name, { format, size: 'full' }),
  );
  graph.raster({
    name: 'engine.gbuffer',
    shader: frame.scene.shaderFor('gbuffer'),
    color: layers.map((target) => ({ target, clear: [0, 0, 0, 0] })),
    depth: { target: depth, clear: 0 },
    draw: (context) => frame.scene.draw(context, { pass: 'gbuffer', view: frame.view }),
  });
  graph.shared.gDepth = depth;
  for (const layer of layers) graph.shared[layer.name] = layer;
}
