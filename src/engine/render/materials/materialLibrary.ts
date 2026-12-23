import type { ContentLibrary } from '../../content/contentLibrary.ts';
import type { Defines } from '../../gpu/preprocess.ts';
import type { PipelineCache } from '../../gpu/pipelineCache.ts';
import type { ShaderLibrary } from '../../gpu/shaderLibrary.ts';
import { StructBuffer } from '../../gpu/structLayout.ts';
import { BindGroup, layoutEntries } from '../../gpu/bindLayout.ts';
import { materialConfig, type MaterialConfig } from './materialConfig.ts';
import type { MaterialModels } from './materialModels.ts';
import type { TextureCache } from './textureCache.ts';

/** 可以直接拿来画的材质。 */
export interface Material {
  readonly config: MaterialConfig;
  /** 加到场景 pass 着色器上的 define。 */
  readonly defines: Defines;
  readonly bindGroup: GPUBindGroup;
}

/** 把材质配置变成绑定组。内容相同的配置共用一个。 */
export class MaterialLibrary {
  private readonly device: GPUDevice;
  private readonly content: ContentLibrary;
  private readonly models: MaterialModels;
  private readonly shaders: ShaderLibrary;
  private readonly pipelines: PipelineCache;
  private readonly textures: TextureCache;
  private readonly named = new Map<string, Promise<Material>>();
  private readonly embedded = new WeakMap<MaterialConfig, Promise<Material>>();

  constructor(services: {
    device: GPUDevice;
    content: ContentLibrary;
    models: MaterialModels;
    shaders: ShaderLibrary;
    pipelines: PipelineCache;
    textures: TextureCache;
  }) {
    this.device = services.device;
    this.content = services.content;
    this.models = services.models;
    this.shaders = services.shaders;
    this.pipelines = services.pipelines;
    this.textures = services.textures;
  }

  /** 按 content/ 下的路径取，如 `materials/copper_aged`。 */
  load(path: string): Promise<Material> {
    const known = this.named.get(path) ?? this.create(this.content.load(path, materialConfig), path);
    this.named.set(path, known);
    return known;
  }

  /** 模型文件自带的材质。 */
  fromConfig(config: MaterialConfig, label: string): Promise<Material> {
    const known = this.embedded.get(config) ?? this.create(config, label);
    this.embedded.set(config, known);
    return known;
  }

  private async create(config: MaterialConfig, label: string): Promise<Material> {
    const model = this.models.get(config.model);
    const { reflection } = this.shaders.program({ path: model.shader, defines: config.defines });
    const bindings = reflection.bindings.filter(({ group }) => group === BindGroup.material);
    const slots = model.textures ?? {};
    for (const name of Object.keys(config.textures)) {
      if (!(name in slots)) throw new Error(`材质 ${label}：模型 ${config.model} 没有贴图 ${name}`);
    }

    const entries = await Promise.all(
      bindings.map(async (binding): Promise<GPUBindGroupEntry> => {
        if (binding.space === 'uniform') {
          const values = { ...model.params, ...config.params };
          const data = new StructBuffer(reflection.struct(binding.type)).setAll(values);
          return { binding: binding.binding, resource: { buffer: this.uniformBuffer(data.bytes, label) } };
        }
        const slot = slots[binding.name];
        if (!slot) throw new Error(`材质模型 ${config.model} 没有登记贴图 ${binding.name}`);
        const texture = await this.textures.load(
          config.textures[binding.name],
          slot,
          `${label}/${binding.name}`,
        );
        return { binding: binding.binding, resource: texture.createView() };
      }),
    );
    const layout = this.pipelines.groupLayout(layoutEntries(bindings, BindGroup.material, false));
    return {
      config,
      defines: { ...config.defines, SURFACE_MODEL: model.shader, ALPHA_MASK: config.alphaMode === 'mask' },
      bindGroup: this.device.createBindGroup({ label, layout, entries }),
    };
  }

  private uniformBuffer(bytes: ArrayBuffer, label: string): GPUBuffer {
    const usage = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    const buffer = this.device.createBuffer({ label, size: bytes.byteLength, usage });
    this.device.queue.writeBuffer(buffer, 0, bytes);
    return buffer;
  }
}
