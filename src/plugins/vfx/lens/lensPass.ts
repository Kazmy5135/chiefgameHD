import type { FrameContext, RenderGraph } from '#engine';
import type { LensProgress } from './lensEffect.ts';

/** 盖在所有东西前面。镜头上的东西不随场景动，所以把盖住的地方的运动矢量也抹成 0，抗锯齿才不会拖影。 */
export function addLensPass(graph: RenderGraph, frame: FrameContext, progress: LensProgress): void {
  if (progress.ink >= 1 && progress.scald >= 1) return;
  const { hdr, motion } = frame.targets;
  graph.fullscreen({
    name: 'vfx.lens',
    shader: { path: 'plugins/vfx/shaders/lens.wgsl' },
    bindings: { lens: { ...progress }, background: graph.copy('vfx.lensBackground', hdr) },
    color: [{ target: hdr }, { target: motion }],
    blend: {
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
    },
  });
}
