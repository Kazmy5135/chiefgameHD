import type { ShaderBinding } from '../gpu/reflect.ts';
import { viewDimensionOf } from '../gpu/bindLayout.ts';
import type { Program } from '../gpu/shaderLibrary.ts';
import { StructBuffer, type StructLayout, type UniformValues } from '../gpu/structLayout.ts';
import type { UniformArena } from '../gpu/uniformArena.ts';
import type { BindingValue } from './passTypes.ts';
import { GraphBuffer, GraphTexture, GraphTextureView } from './resources.ts';

/**
 * 把一个绑定值变成 WebGPU 能用的资源。视图的维度由着色器里的类型决定。
 * 同一个资源每次都给同一个对象，PassGroups 靠这个认出绑过的组。
 */
export function toBindingResource(
  binding: ShaderBinding,
  value: BindingValue,
  program: Program,
  uniforms: UniformArena,
): GPUBindingResource {
  if (value instanceof GraphTexture) return textureView(binding, value.view({}));
  if (value instanceof GraphTextureView) return textureView(binding, value);
  if (value instanceof GraphBuffer) return wholeBuffer(value.gpu!);
  if (value instanceof GPUBuffer) return wholeBuffer(value);
  if (value instanceof GPUSampler) return value;
  if (isBufferBinding(value)) return value;
  const layout = program.reflection.struct(binding.type);
  return uniforms.push(blankStruct(layout).setAll(value).bytes);
}

const wholeBuffers = new WeakMap<GPUBuffer, GPUBufferBinding>();

function wholeBuffer(buffer: GPUBuffer): GPUBufferBinding {
  let binding = wholeBuffers.get(buffer);
  if (!binding) wholeBuffers.set(buffer, (binding = { buffer }));
  return binding;
}

const scratch = new WeakMap<StructLayout, StructBuffer>();

/** 内容马上会被抄走，同一种结构体共用一份，用前清零。 */
function blankStruct(layout: StructLayout): StructBuffer {
  let buffer = scratch.get(layout);
  if (!buffer) scratch.set(layout, (buffer = new StructBuffer(layout)));
  return buffer.clear();
}

function isBufferBinding(value: GPUBufferBinding | UniformValues): value is GPUBufferBinding {
  return value.buffer instanceof GPUBuffer;
}

function textureView(binding: ShaderBinding, view: GraphTextureView): GPUTextureView {
  const isStorage = binding.type.startsWith('texture_storage');
  return createView(view, viewDimensionOf(binding.type), isStorage ? 1 : undefined);
}

const views = new WeakMap<GPUTexture, Map<string, GPUTextureView>>();

/** 纹理跨帧复用，同样的视图只建一次。 */
export function createView(
  { texture, range }: GraphTextureView,
  dimension: GPUTextureViewDimension,
  defaultMipCount?: number,
): GPUTextureView {
  const gpu = texture.gpu;
  if (!gpu) throw new Error(`纹理 ${texture.name} 还没有分配`);
  const mip = range.mip ?? 0;
  const mipCount = range.mipCount ?? (range.mip === undefined ? defaultMipCount : 1);
  const layer = range.layer ?? 0;
  const layerCount = range.layerCount ?? (dimension === '2d' ? 1 : undefined);

  let known = views.get(gpu);
  if (!known) views.set(gpu, (known = new Map()));
  const key = `${dimension}|${mip}|${mipCount}|${layer}|${layerCount}`;
  let view = known.get(key);
  if (!view) {
    view = gpu.createView({
      dimension,
      baseMipLevel: mip,
      mipLevelCount: mipCount,
      baseArrayLayer: layer,
      arrayLayerCount: layerCount,
    });
    known.set(key, view);
  }
  return view;
}
