import type { ShaderBinding } from '../gpu/reflect.ts';
import { viewDimensionOf } from '../gpu/bindLayout.ts';
import type { Program } from '../gpu/shaderLibrary.ts';
import { StructBuffer, type UniformValues } from '../gpu/structLayout.ts';
import type { UniformArena } from '../gpu/uniformArena.ts';
import type { BindingValue } from './passTypes.ts';
import { GraphBuffer, GraphTexture, GraphTextureView } from './resources.ts';

/** 把一个绑定值变成 WebGPU 能用的资源。视图的维度由着色器里的类型决定。 */
export function toBindingResource(
  binding: ShaderBinding,
  value: BindingValue,
  program: Program,
  uniforms: UniformArena,
): GPUBindingResource {
  if (value instanceof GraphTexture) return textureView(binding, value.view({}));
  if (value instanceof GraphTextureView) return textureView(binding, value);
  if (value instanceof GraphBuffer) return { buffer: value.gpu! };
  if (value instanceof GPUBuffer) return { buffer: value };
  if (value instanceof GPUSampler) return value;
  if (isBufferBinding(value)) return value;
  const layout = program.reflection.struct(binding.type);
  return uniforms.push(new StructBuffer(layout).setAll(value).bytes);
}

function isBufferBinding(value: GPUBufferBinding | UniformValues): value is GPUBufferBinding {
  return value.buffer instanceof GPUBuffer;
}

function textureView(binding: ShaderBinding, view: GraphTextureView): GPUTextureView {
  const isStorage = binding.type.startsWith('texture_storage');
  return createView(view, viewDimensionOf(binding.type), isStorage ? 1 : undefined);
}

export function createView(
  { texture, range }: GraphTextureView,
  dimension: GPUTextureViewDimension,
  defaultMipCount?: number,
): GPUTextureView {
  const gpu = texture.gpu;
  if (!gpu) throw new Error(`纹理 ${texture.name} 还没有分配`);
  return gpu.createView({
    dimension,
    baseMipLevel: range.mip ?? 0,
    mipLevelCount: range.mipCount ?? (range.mip === undefined ? defaultMipCount : 1),
    baseArrayLayer: range.layer ?? 0,
    arrayLayerCount: range.layerCount ?? (dimension === '2d' ? 1 : undefined),
  });
}
