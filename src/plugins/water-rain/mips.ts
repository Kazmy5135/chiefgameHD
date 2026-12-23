import type { GraphTexture, RenderGraph } from '#engine';

const SMALLEST = 16;

export function mipCount(size: number): number {
  return Math.max(1, Math.floor(Math.log2(size / SMALLEST)) + 1);
}

/** 由第 0 级逐级求平均，填满其余 mip。 */
export function buildMips(graph: RenderGraph, name: string, texture: GraphTexture): void {
  const { format, layers, mips } = texture.desc;
  const shader = {
    path: 'plugins/water-rain/shaders/simulate/downsample.wgsl',
    defines: { FORMAT: format, LAYERS: `${layers}u` },
  };
  for (let mip = 1; mip < mips; mip++) {
    const output = texture.view({ mip });
    graph.compute({
      name,
      shader,
      bindings: { source: texture.view({ mip: mip - 1 }), output },
      dispatch: { over: output },
    });
  }
}
