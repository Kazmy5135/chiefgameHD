import type { Bindings, RenderGraph } from '#engine';
import type { BuildGeometry } from './geometryWorkers.ts';
import { packLights } from './lightList.ts';
import { TraceScene, type TraceSceneOptions } from './traceScene.ts';
import type { TraceSource } from './traceSource.ts';
import { GpuMirror } from './wordStore.ts';

export interface SceneBuffersOptions extends TraceSceneOptions {
  /** 画面里的模型换粗一级后最多再偏几个像素。 */
  readonly lodPixelError: number;
}

/** 光追场景和全场的灯，以及它们在显存里的缓冲。 */
export class SceneBuffers {
  private readonly device: GPUDevice;
  private readonly scene: TraceScene;
  private readonly options: SceneBuffersOptions;
  private lights: GPUBuffer | undefined;
  private readonly mirrors: Readonly<Record<string, GpuMirror>>;

  constructor(device: GPUDevice, options: SceneBuffersOptions, build: BuildGeometry) {
    this.device = device;
    this.options = options;
    this.scene = new TraceScene(options, build);
    this.mirrors = {
      traceNodes: new GpuMirror(device, this.scene.nodes, 'gi.traceNodes'),
      traceTriangles: new GpuMirror(device, this.scene.triangles, 'gi.traceTriangles'),
      traceInstances: new GpuMirror(device, this.scene.instances, 'gi.traceInstances'),
      traceMaterials: new GpuMirror(device, this.scene.materials, 'gi.traceMaterials'),
    };
  }

  /** 等现有模型的几何全部建好。 */
  prepare(source: TraceSource): Promise<void> {
    return this.scene.prepare(source);
  }

  /** 跟上场景的变化；之后任何 pass 声明了 trace*、giFrame 就会自动绑上。isCut 表示刚切过镜头。 */
  update(graph: RenderGraph, source: TraceSource, isCut: boolean): void {
    const lights = source.lights();
    const { proxyError, lodPixelError } = this.options;
    this.scene.update(source, isCut);
    const buffers = Object.entries(this.mirrors).map(([name, mirror]) => [name, mirror.sync()]);
    Object.assign(graph.shared, Object.fromEntries(buffers) as Bindings, {
      traceLights: this.uploadLights(packLights(lights)),
      giFrame: { lightCount: lights.length, proxyError, lodPixelError },
    } satisfies Bindings);
  }

  /** 打中的是哪个模型的哪一块，写日志用。 */
  describe(root: number, triangle: number): string {
    return this.scene.describe(root, triangle);
  }

  destroy(): void {
    for (const mirror of Object.values(this.mirrors)) mirror.destroy();
    this.lights?.destroy();
  }

  private uploadLights(data: ArrayBuffer): GPUBuffer {
    if (!this.lights || this.lights.size < data.byteLength) {
      this.lights?.destroy();
      const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
      this.lights = this.device.createBuffer({ label: 'gi.traceLights', size: data.byteLength, usage });
    }
    this.device.queue.writeBuffer(this.lights, 0, data);
    return this.lights;
  }
}
