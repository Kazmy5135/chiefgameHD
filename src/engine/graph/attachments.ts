import { createView } from './bindingResolver.ts';
import type { ColorTarget, DepthTarget } from './passTypes.ts';
import { GraphTexture, type GraphTextureView } from './resources.ts';

export function asView(target: GraphTexture | GraphTextureView): { texture: GraphTexture; mip: number } {
  return target instanceof GraphTexture
    ? { texture: target, mip: 0 }
    : { texture: target.texture, mip: target.range.mip ?? 0 };
}

export function formatOf(target: GraphTexture | GraphTextureView): GPUTextureFormat {
  return asView(target).texture.desc.format;
}

function attachmentView(target: GraphTexture | GraphTextureView): GPUTextureView {
  return createView(target instanceof GraphTexture ? target.view({ mip: 0 }) : target, '2d', 1);
}

export function colorAttachment({ target, clear }: ColorTarget): GPURenderPassColorAttachment {
  return {
    view: attachmentView(target),
    loadOp: clear ? 'clear' : 'load',
    clearValue: clear,
    storeOp: 'store',
  };
}

export function depthAttachment({
  target,
  clear,
  readOnly,
}: DepthTarget): GPURenderPassDepthStencilAttachment {
  const view = attachmentView(target);
  if (readOnly) return { view, depthReadOnly: true };
  return {
    view,
    depthLoadOp: clear === undefined ? 'load' : 'clear',
    depthClearValue: clear,
    depthStoreOp: 'store',
  };
}
