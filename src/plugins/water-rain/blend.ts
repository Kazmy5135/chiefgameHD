const add = (srcFactor: GPUBlendFactor, dstFactor: GPUBlendFactor): GPUBlendComponent => ({
  operation: 'add',
  srcFactor,
  dstFactor,
});

/** 直接相加，不动 alpha。 */
export const ADDITIVE: GPUBlendState = { color: add('one', 'one'), alpha: add('zero', 'one') };

/** 颜色已乘过不透明度；目标的 alpha 保持不变。 */
export const PREMULTIPLIED: GPUBlendState = {
  color: add('one', 'one-minus-src-alpha'),
  alpha: add('zero', 'one'),
};
