import type { ShaderBinding } from './reflect.ts';

/** 绑定组的固定分工，见 docs/ARCHITECTURE.md「绑定约定」。 */
export const BindGroup = { frame: 0, pass: 1, material: 2, draw: 3 } as const;

const ALL_STAGES = 7; // VERTEX | FRAGMENT | COMPUTE
const COMPUTE_STAGE = 4;
const FRAGMENT_STAGE = 2;
const RASTER_STAGES = 3;

/** 把反射到的绑定翻译成 WebGPU 的布局条目。frame 组要跨管线共用，所以对所有阶段可见。 */
export function layoutEntries(
  bindings: readonly ShaderBinding[],
  group: number,
  isCompute: boolean,
): GPUBindGroupLayoutEntry[] {
  return bindings
    .filter((binding) => binding.group === group)
    .sort((a, b) => a.binding - b.binding)
    .map((binding) => ({
      binding: binding.binding,
      visibility: visibilityOf(binding, group, isCompute),
      ...resourceLayout(binding),
    }));
}

function visibilityOf(binding: ShaderBinding, group: number, isCompute: boolean): number {
  if (group === BindGroup.frame) return ALL_STAGES;
  if (isCompute) return COMPUTE_STAGE;
  return binding.access === 'read' ? RASTER_STAGES : FRAGMENT_STAGE;
}

function resourceLayout(binding: ShaderBinding): Omit<GPUBindGroupLayoutEntry, 'binding' | 'visibility'> {
  const { type, space, access } = binding;
  if (space === 'uniform') return { buffer: { type: 'uniform' } };
  if (space === 'storage') return { buffer: { type: access === 'read' ? 'read-only-storage' : 'storage' } };
  if (type === 'sampler') return { sampler: { type: 'filtering' } };
  if (type === 'sampler_comparison') return { sampler: { type: 'comparison' } };

  const viewDimension = viewDimensionOf(type);
  const storage = /^texture_storage_\w+<\s*(\w+)\s*,\s*(\w+)\s*>$/.exec(type);
  if (storage) {
    return {
      storageTexture: {
        format: storage[1].replace('_', '-') as GPUTextureFormat,
        access: storage[2].replace('_', '-').replace(/^(read|write)$/, '$1-only') as GPUStorageTextureAccess,
        viewDimension,
      },
    };
  }
  if (type.startsWith('texture_depth')) return { texture: { sampleType: 'depth', viewDimension } };
  const scalar = /<\s*([fui])32\s*>/.exec(type)?.[1] ?? 'f';
  const float = binding.isLoadOnly ? 'unfilterable-float' : 'float';
  const sampleType = ({ f: float, u: 'uint', i: 'sint' } as const)[scalar as 'f' | 'u' | 'i'];
  return { texture: { sampleType, viewDimension } };
}

/** 由 WGSL 纹理类型得到视图维度：texture_depth_2d_array → 2d-array。 */
export function viewDimensionOf(type: string): GPUTextureViewDimension {
  const dimension = /_(cube_array|cube|2d_array|2d|3d|1d)\b/.exec(type)?.[1] ?? '2d';
  return dimension.replace('_', '-') as GPUTextureViewDimension;
}
