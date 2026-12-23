import type { ShaderLibrary } from '../../gpu/shaderLibrary.ts';
import { StructBuffer, type StructLayout } from '../../gpu/structLayout.ts';
import type { GraphBuffer, RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';
import { extractLights, MAX_LIGHTS, packLights } from '../lights.ts';
import { assignShadowLayers } from '../localShadowViews.ts';
import type { EngineQuality } from '../quality.ts';
import type { View } from '../view.ts';
import { addClusters } from './clusters.ts';
import { LocalShadowMap } from './localShadowMap.ts';

/** 局部灯：收集、分配阴影层、上传、分簇。 */
export class LocalLights {
  private readonly device: GPUDevice;
  private readonly quality: EngineQuality;
  private readonly lightLayout: StructLayout;
  private readonly shadowLayout: StructLayout;
  private readonly lightBuffer: GPUBuffer;
  private readonly shadowBuffer: GPUBuffer;
  private readonly shadowMap: LocalShadowMap;
  private count = 0;

  constructor(device: GPUDevice, shaders: ShaderLibrary, quality: EngineQuality) {
    this.device = device;
    this.quality = quality;
    const defines = { SHADOW_SAMPLES: quality.shadowSamples };
    const { reflection } = shaders.program({ path: 'engine/shaders/shadows.wgsl', defines });
    this.lightLayout = reflection.struct('Light');
    this.shadowLayout = reflection.struct('LocalShadow');
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const lightBytes = MAX_LIGHTS * this.lightLayout.size;
    const shadowBytes = quality.localShadowLayers * this.shadowLayout.size;
    this.lightBuffer = device.createBuffer({ label: 'lights', size: lightBytes, usage });
    this.shadowBuffer = device.createBuffer({ label: 'local shadows', size: shadowBytes, usage });
    this.shadowMap = new LocalShadowMap(device, quality);
  }

  /** 换场景时调用。 */
  reset(): void {
    this.shadowMap.reset();
  }

  addPasses(graph: RenderGraph, frame: FrameContext): void {
    const lights = extractLights(frame.world, frame.view, frame.time);
    this.count = lights.length;
    const cameras = assignShadowLayers(lights, this.quality.localShadowLayers);
    const views = cameras.map((camera) => frame.createView(camera));
    this.upload(this.lightBuffer, packLights(lights, this.lightLayout));
    this.upload(this.shadowBuffer, packShadows(views, this.shadowLayout));
    graph.shared.localShadows = this.shadowBuffer;
    this.shadowMap.addPasses(graph, frame, views);
    graph.shared.lights = this.lightBuffer;
    graph.shared.clusters = this.cluster(graph, frame.view);
  }

  cluster(graph: RenderGraph, view: View): GraphBuffer {
    return addClusters(graph, view, this.lightBuffer, this.count);
  }

  private upload(target: GPUBuffer, data: StructBuffer): void {
    this.device.queue.writeBuffer(target, 0, data.bytes);
  }
}

function packShadows(views: readonly View[], layout: StructLayout): StructBuffer {
  const buffer = new StructBuffer(layout, Math.max(1, views.length));
  views.forEach(({ viewProjection }, i) => buffer.set('matrix', viewProjection, i));
  return buffer;
}
