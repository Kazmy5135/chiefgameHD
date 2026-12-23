import { BindGroup } from '../gpu/bindLayout.ts';
import type { RasterPipelineDesc } from '../gpu/pipelineCache.ts';
import type { ShaderRef } from '../gpu/preprocess.ts';
import type { RasterContext } from '../graph/index.ts';
import type { Entity, World } from '../ecs/world.ts';
import type { SceneDrawer, SceneDrawOptions, ScenePass } from './feature.ts';
import { extractInstances, type Batch, type InstanceList } from './instances.ts';
import { STANDARD_MODEL } from './materials/materialModels.ts';
import { DEPTH_VERTEX_LAYOUT, MESH_VERTEX_LAYOUT } from './meshBuffers.ts';
import type { RenderPrimitive } from './renderPrimitive.ts';
import type { View } from './view.ts';

const SHADERS: Readonly<Record<ScenePass, string>> = {
  depth: 'engine/render/shaders/mesh_depth.wgsl',
  gbuffer: 'engine/render/shaders/mesh_gbuffer.wgsl',
  forward: 'engine/render/shaders/mesh_forward.wgsl',
};

/** 一帧里所有视角加起来最多能画多少个实例。 */
const MAX_VISIBLE = 1 << 18;

const PREMULTIPLIED: GPUBlendState = {
  color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
};

/** 把场景网格按视角剔除、合批，画进任意光栅 pass。 */
export class SceneRenderer implements SceneDrawer {
  /** 着色器里需要、但和材质无关的 define。 */
  private readonly defines: Readonly<Record<string, number>>;
  private readonly device: GPUDevice;
  private readonly visible = new Uint32Array(MAX_VISIBLE);
  private readonly visibleBuffer: GPUBuffer;
  private visibleCount = 0;
  private list: InstanceList = { batches: [], data: new Float32Array(), still: [] };
  private version = 0;
  private instanceBuffer: GPUBuffer | undefined;
  private readonly drawGroups = new Map<GPUBindGroupLayout, GPUBindGroup>();

  constructor(device: GPUDevice, shadowSamples: number) {
    this.device = device;
    this.defines = { SHADOW_SAMPLES: shadowSamples };
    this.visibleBuffer = device.createBuffer({
      label: 'visible instances',
      size: this.visible.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
  }

  /** 每帧录制前调用。 */
  prepare(world: World): void {
    this.visibleCount = 0;
    this.drawGroups.clear();
    const { still } = this.list;
    this.list = extractInstances(world);
    if (!isSameList(still, this.list.still)) this.version++;
    const { byteLength } = this.list.data;
    if (byteLength > 0 && (this.instanceBuffer?.size ?? 0) < byteLength) {
      this.instanceBuffer?.destroy();
      this.instanceBuffer = this.device.createBuffer({
        label: 'instances',
        size: Math.ceil(byteLength * 1.5),
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    }
    if (this.instanceBuffer && byteLength > 0) {
      this.device.queue.writeBuffer(this.instanceBuffer, 0, this.list.data);
    }
  }

  /** 录制完、提交前调用。 */
  flush(): void {
    this.device.queue.writeBuffer(this.visibleBuffer, 0, this.visible, 0, this.visibleCount);
  }

  /** 换场景时调用。新旧场景的实体编号可能一样，要明确算作变了。 */
  reset(): void {
    this.version++;
  }

  get staticVersion(): number {
    return this.version;
  }

  get primitives(): RenderPrimitive[] {
    return this.list.batches.map(({ primitive }) => primitive);
  }

  shaderFor(pass: ScenePass): ShaderRef {
    const defines = { ...this.defines, SURFACE_MODEL: STANDARD_MODEL.shader, ALPHA_MASK: false };
    return { path: SHADERS[pass], defines };
  }

  draw({ encoder, setPipeline }: RasterContext, options: SceneDrawOptions): void {
    if (!this.instanceBuffer) return;
    const isTransparent = options.set === 'transparent';
    const batches = this.list.batches.filter(({ primitive }) => {
      if (options.pass === 'depth' && !primitive.castShadow) return false;
      return (primitive.material.config.alphaMode === 'blend') === isTransparent;
    });
    if (isTransparent) sortFarToNear(batches, options.view);
    for (const batch of batches) {
      const range = this.cull(batch, options.view);
      if (range.count === 0) continue;
      const { mesh, material, skinned } = batch.primitive;
      const bound = setPipeline(this.pipelineFor(batch.primitive, options.pass));
      const layout = bound.groupLayouts[BindGroup.draw];
      encoder.setBindGroup(BindGroup.material, material.bindGroup);
      encoder.setBindGroup(BindGroup.draw, this.drawGroup(layout));
      encoder.setVertexBuffer(0, skinned ? skinned.positions[skinned.current] : mesh.positions);
      if (options.pass !== 'depth' || material.config.alphaMode === 'mask') {
        encoder.setVertexBuffer(1, skinned?.attributes ?? mesh.attributes);
        encoder.setVertexBuffer(2, skinned ? skinned.positions[1 - skinned.current] : mesh.positions);
        encoder.setVertexBuffer(3, mesh.positions);
        encoder.setVertexBuffer(4, mesh.attributes);
      }
      encoder.setIndexBuffer(mesh.indices, 'uint32');
      encoder.drawIndexed(mesh.indexCount, range.count, 0, 0, range.first);
    }
  }

  private cull({ instances }: Batch, view: View): { first: number; count: number } {
    const first = this.visibleCount;
    for (const { index, bounds } of instances) {
      if (view.frustum.intersects(bounds)) this.visible[this.visibleCount++] = index;
    }
    if (this.visibleCount > MAX_VISIBLE) throw new Error('可见实例超出 MAX_VISIBLE');
    return { first, count: this.visibleCount - first };
  }

  private pipelineFor({ material }: RenderPrimitive, pass: ScenePass): RasterPipelineDesc {
    const { config, defines } = material;
    const isDepthOnly = pass === 'depth' && config.alphaMode !== 'mask';
    const isBlended = config.alphaMode === 'blend';
    return {
      shader: { path: SHADERS[pass], defines: { ...this.defines, ...defines } },
      vertex: 'vertexMain',
      fragment: isDepthOnly ? null : 'fragmentMain',
      buffers: isDepthOnly ? DEPTH_VERTEX_LAYOUT : MESH_VERTEX_LAYOUT,
      // 阴影两面都画，薄铁皮才不会漏光
      cull: config.doubleSided || pass === 'depth' ? 'none' : 'back',
      blend: isBlended ? PREMULTIPLIED : undefined,
      depth: { write: !isBlended },
    };
  }

  private drawGroup(layout: GPUBindGroupLayout): GPUBindGroup {
    let group = this.drawGroups.get(layout);
    if (!group) {
      const buffers = [this.instanceBuffer!, this.visibleBuffer];
      const entries = buffers.map((buffer, binding) => ({ binding, resource: { buffer } }));
      group = this.device.createBindGroup({ layout, entries });
      this.drawGroups.set(layout, group);
    }
    return group;
  }
}

function isSameList(a: readonly Entity[], b: readonly Entity[]): boolean {
  return a.length === b.length && a.every((entity, i) => entity === b[i]);
}

/** 整批按第一个实例的距离排，同一批里不再细排；互相穿插的半透明物请用不同的材质配置。 */
function sortFarToNear(batches: Batch[], { position }: View): void {
  const distance = ({ instances: [{ bounds }] }: Batch): number =>
    Math.hypot(bounds[0] - position[0], bounds[1] - position[1], bounds[2] - position[2]);
  batches.sort((a, b) => distance(b) - distance(a));
}
