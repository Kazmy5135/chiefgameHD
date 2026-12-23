import type { GraphTexture, RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';
import type { Look } from '../look.ts';

const BLOOM_LEVELS = 6;

/** 泛光、色调映射，画到画布。 */
export function addFinish(graph: RenderGraph, frame: FrameContext, look: Look, output: GraphTexture): void {
  const { hdr } = frame.targets;
  const { bloomSpread, ...grading } = look;
  graph.fullscreen({
    name: 'engine.tonemap',
    shader: { path: 'engine/render/shaders/tonemap.wgsl' },
    bindings: { hdr, bloom: addBloom(graph, hdr, bloomSpread), params: grading },
    color: [{ target: output, clear: [0, 0, 0, 1] }],
  });
}

function addBloom(graph: RenderGraph, hdr: GraphTexture, spread: number): GraphTexture {
  const size = [Math.ceil(hdr.width / 2), Math.ceil(hdr.height / 2)] as const;
  const desc = { format: 'rgba16float', size, mips: BLOOM_LEVELS } as const;
  const down = graph.texture('engine.bloomDown', desc);
  for (let mip = 0; mip < BLOOM_LEVELS; mip++) {
    const output = down.view({ mip });
    graph.compute({
      name: 'engine.bloom',
      shader: { path: 'engine/render/shaders/bloom_downsample.wgsl' },
      bindings: { output, source: mip === 0 ? hdr : down.view({ mip: mip - 1 }) },
      dispatch: { over: output },
    });
  }
  const up = graph.texture('engine.bloomUp', desc);
  for (let mip = BLOOM_LEVELS - 2; mip >= 0; mip--) {
    const isSmallest = mip === BLOOM_LEVELS - 2;
    const output = up.view({ mip });
    graph.compute({
      name: 'engine.bloom',
      shader: { path: 'engine/render/shaders/bloom_upsample.wgsl' },
      bindings: {
        output,
        params: { spread },
        same: down.view({ mip }),
        smaller: (isSmallest ? down : up).view({ mip: mip + 1 }),
      },
      dispatch: { over: output },
    });
  }
  return up;
}
