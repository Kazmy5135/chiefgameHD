import type { Bindings, RenderGraph } from '#engine';
import { TraceScene, type TraceSceneOptions } from './traceScene.ts';
import type { TraceSource } from './traceSource.ts';
import { GpuMirror } from './wordStore.ts';

/** 光追场景和它在显存里的四个缓冲。 */
export class SceneBuffers {
  private readonly scene: TraceScene;
  private readonly mirrors: Readonly<Record<string, GpuMirror>>;

  constructor(device: GPUDevice, options: TraceSceneOptions) {
    this.scene = new TraceScene(options);
    this.mirrors = {
      traceNodes: new GpuMirror(device, this.scene.nodes, 'gi.traceNodes'),
      traceTriangles: new GpuMirror(device, this.scene.triangles, 'gi.traceTriangles'),
      traceInstances: new GpuMirror(device, this.scene.instances, 'gi.traceInstances'),
      traceMaterials: new GpuMirror(device, this.scene.materials, 'gi.traceMaterials'),
    };
  }

  /** 跟上场景的变化；之后任何 pass 声明了 trace* 就会自动绑上。 */
  update(graph: RenderGraph, source: TraceSource): void {
    this.scene.update(source);
    const buffers = Object.entries(this.mirrors).map(([name, mirror]) => [name, mirror.sync()]);
    Object.assign(graph.shared, Object.fromEntries(buffers) as Bindings);
  }
}
