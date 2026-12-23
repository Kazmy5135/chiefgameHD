import type { FrameContext, GraphBuffer, GraphTexture, RenderGraph, ShaderRef } from '#engine';
import { DRAW_OFFSETS } from './particleBuffers.ts';
import type { DrawInputs } from './particlePasses.ts';

const SHADERS = 'plugins/vfx/shaders/smoke';

/** a 存的是透过率，从 1 开始往下乘；moments 输出的 a 是 0，用同一种混合就成了累加。 */
const LAYERED: GPUBlendState = {
  color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
  alpha: { srcFactor: 'zero', dstFactor: 'one-minus-src-alpha', operation: 'add' },
};
const COMPOSITE: GPUBlendState = {
  color: { srcFactor: 'one', dstFactor: 'src-alpha', operation: 'add' },
  alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
};

/**
 * 汽又大又软、一层叠一层，是最费的一种，所以缩小了画再盖回去。
 * 返回汽沿深度的分布：之后画的火花、墨靠它知道自己身前有多少汽。
 */
export function addSmokePasses(
  graph: RenderGraph,
  frame: FrameContext,
  { buffers, flipbookTextures, flipbookTable, quality }: DrawInputs,
  order: GraphBuffer,
): GraphTexture {
  const { layers, particles, particleLights, drawArguments } = buffers;
  const { hdr } = frame.targets;
  const scale = quality.smokeReduction;
  const size = [Math.ceil(hdr.width / scale), Math.ceil(hdr.height / scale)] as const;
  const smokeDepth = graph.texture('vfx.smokeDepth', { size, format: 'r32float' });
  const smokeColor = graph.texture('vfx.smokeColor', { size, format: 'rgba16float' });
  const smokeMoments = graph.texture('vfx.smokeMoments', { size, format: 'rgba16float' });

  graph.fullscreen({
    name: 'vfx.smokeDepth',
    shader: { path: `${SHADERS}/depth.wgsl` },
    bindings: { reduction: { scale } },
    color: [{ target: smokeDepth, clear: [0, 0, 0, 0] }],
  });
  const shader: ShaderRef = { path: `${SHADERS}/draw.wgsl` };
  graph.raster({
    name: 'vfx.smoke',
    shader,
    bindings: {
      layers,
      particles,
      particleLights,
      order,
      smokeDepth,
      flipbookLight: graph.external('vfx.flipbookLight', flipbookTextures.light),
      flipbookMotion: graph.external('vfx.flipbookMotion', flipbookTextures.motion),
      flipbooks: { books: flipbookTable },
    },
    color: [
      { target: smokeColor, clear: [0, 0, 0, 1] },
      { target: smokeMoments, clear: [0, 0, 0, 0] },
    ],
    draw: ({ encoder, setPipeline }) => {
      setPipeline({ shader, blend: LAYERED });
      encoder.drawIndirect(drawArguments, DRAW_OFFSETS.smoke);
    },
  });
  graph.fullscreen({
    name: 'vfx.smokeComposite',
    shader: { path: `${SHADERS}/composite.wgsl` },
    bindings: { smokeColor, smokeDepth },
    color: [{ target: hdr }],
    blend: COMPOSITE,
  });
  return smokeMoments;
}
