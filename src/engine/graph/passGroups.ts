import { BindGroup } from '../gpu/bindLayout.ts';
import type { BoundPipeline } from '../gpu/pipelineCache.ts';
import type { ShaderBinding } from '../gpu/reflect.ts';
import type { Program } from '../gpu/shaderLibrary.ts';
import type { UniformArena } from '../gpu/uniformArena.ts';
import { toBindingResource } from './bindingResolver.ts';
import type { Bindings } from './passTypes.ts';

/** 连续这么多帧没用过的组丢掉：换分辨率、换场景以后，旧贴图的组不会再用。 */
const RETIRE_AFTER_FRAMES = 120;

interface KnownGroup {
  readonly resources: readonly GPUBindingResource[];
  readonly group: GPUBindGroup;
  lastUsed: number;
}

/**
 * pass 组跨帧留着用。一帧一百多个组，绑的东西和前几帧几乎都一样，重建要好几毫秒。
 * 同一个资源每次都换算成同一个对象（见 bindingResolver），所以逐个比对象就知道能不能用旧的。
 */
export class PassGroups {
  private readonly device: GPUDevice;
  private readonly uniforms: UniformArena;
  private readonly known = new Map<GPUBindGroupLayout, KnownGroup[]>();
  private readonly declared = new WeakMap<Program, readonly ShaderBinding[]>();
  private frame = 0;

  constructor(device: GPUDevice, uniforms: UniformArena) {
    this.device = device;
    this.uniforms = uniforms;
  }

  /** 管线没有 pass 组时返回空。 */
  acquire(
    { program, groupLayouts }: BoundPipeline<GPUComputePipeline | GPURenderPipeline>,
    values: Bindings,
  ): GPUBindGroup | undefined {
    const layout = groupLayouts[BindGroup.pass];
    if (!layout) return undefined;
    const bindings = this.bindingsOf(program);
    const resources = bindings.map((binding) => {
      const value = values[binding.name];
      if (value === undefined)
        throw new Error(`${program.key} 用到的 ${binding.name} 不在这个 pass 的声明里`);
      return toBindingResource(binding, value, program, this.uniforms);
    });
    let candidates = this.known.get(layout);
    if (!candidates) this.known.set(layout, (candidates = []));
    let entry = candidates.find((candidate) => isSame(candidate.resources, resources));
    if (!entry) {
      const entries = bindings.map(({ binding }, i) => ({ binding, resource: resources[i] }));
      entry = { resources, group: this.device.createBindGroup({ layout, entries }), lastUsed: this.frame };
      candidates.push(entry);
    }
    entry.lastUsed = this.frame;
    return entry.group;
  }

  endFrame(): void {
    this.frame++;
    if (this.frame % RETIRE_AFTER_FRAMES !== 0) return;
    for (const [layout, groups] of this.known) {
      const kept = groups.filter(({ lastUsed }) => lastUsed >= this.frame - RETIRE_AFTER_FRAMES);
      if (kept.length > 0) this.known.set(layout, kept);
      else this.known.delete(layout);
    }
  }

  private bindingsOf(program: Program): readonly ShaderBinding[] {
    let bindings = this.declared.get(program);
    if (!bindings) {
      bindings = program.reflection.bindings
        .filter(({ group }) => group === BindGroup.pass)
        .sort((a, b) => a.binding - b.binding);
      this.declared.set(program, bindings);
    }
    return bindings;
  }
}

/** 都按绑定号排好了，布局相同时个数和先后也相同。 */
function isSame(a: readonly GPUBindingResource[], b: readonly GPUBindingResource[]): boolean {
  return a.every((resource, i) => resource === b[i]);
}
