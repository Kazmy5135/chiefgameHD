import type { RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';

const HDR_FORMAT: GPUTextureFormat = 'rgba16float';

/** 没有全局光照插件时的间接光。插件替换掉之后，这个 pass 会被自动剔除。 */
export function addDefaultIndirect(graph: RenderGraph): void {
  const diffuse = graph.texture('engine.diffuseIndirect', { format: HDR_FORMAT, size: 'full' });
  const specular = graph.texture('engine.specularIndirect', { format: HDR_FORMAT, size: 'full' });
  graph.compute({
    name: 'engine.defaultIndirect',
    shader: { path: 'engine/render/shaders/default_indirect.wgsl' },
    bindings: { diffuseOutput: diffuse, specularOutput: specular },
    dispatch: { over: diffuse },
  });
  graph.shared.diffuseIndirect = diffuse;
  graph.shared.specularIndirect = specular;
}

export function addLighting(graph: RenderGraph, frame: FrameContext, shadowSamples: number): void {
  const hdr = graph.texture('hdr', { format: HDR_FORMAT, size: 'full' });
  graph.compute({
    name: 'engine.lighting',
    shader: { path: 'engine/render/shaders/lighting.wgsl', defines: { SHADOW_SAMPLES: shadowSamples } },
    bindings: { output: hdr },
    dispatch: { over: hdr },
  });
  frame.targets.hdr = hdr;
}

export function addTransparent(graph: RenderGraph, frame: FrameContext): void {
  graph.raster({
    name: 'engine.transparent',
    shader: frame.scene.shaderFor('forward'),
    color: [{ target: frame.targets.hdr }],
    depth: { target: frame.targets.depth },
    draw: (context) => frame.scene.draw(context, { pass: 'forward', view: frame.view, set: 'transparent' }),
  });
}
