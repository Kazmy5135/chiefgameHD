import type { FrameContext, RenderFeature, RenderGraph } from '#engine';
import { DiffuseGather } from './gather/diffuseGather.ts';
import { addAmbientOcclusion } from './occlusion/ambientOcclusion.ts';
import { ProbeVolume } from './probes/probeVolume.ts';
import type { EconomySettings, LightingGiQuality } from './quality.ts';
import { Reflections } from './reflections/reflections.ts';
import { createGeometryBuilder } from './trace/geometryWorkers.ts';
import { SceneBuffers } from './trace/sceneBuffers.ts';
import type { TraceSource } from './trace/traceSource.ts';

/** 间接光的总流程：更新光追场景和探针，再依次交出漫反射、环境遮蔽、反射、辐照度体。 */
export class GlobalIllumination implements RenderFeature {
  readonly name = 'gi';
  readonly stages: RenderFeature['stages'] = { indirect: (graph, frame) => this.addPasses(graph, frame) };
  private readonly quality: LightingGiQuality;
  private readonly device: GPUDevice;
  private readonly source: TraceSource;
  private readonly buildGeometry = createGeometryBuilder();
  private scene: SceneBuffers;
  private readonly probes: ProbeVolume;
  private readonly gather: DiffuseGather | undefined;
  private readonly reflections: Reflections;
  private framesSinceCut = 0;
  private previousExposure = 0;

  constructor(device: GPUDevice, quality: LightingGiQuality, source: TraceSource) {
    this.device = device;
    this.quality = quality;
    this.source = source;
    this.scene = this.createScene();
    this.probes = new ProbeVolume(device, quality);
    this.gather = quality.gather && new DiffuseGather(device, quality.gather);
    this.reflections = new Reflections(device, quality.reflections);
  }

  /** 模型到位后、第一帧之前由引擎调用并等待。 */
  prepare(): Promise<void> {
    return this.scene.prepare(this.source);
  }

  /** 换场景：旧模型的几何全部扔掉。探针和历史在帧号归零时自己作废。 */
  reset(): void {
    this.scene.destroy();
    this.scene = this.createScene();
  }

  private createScene(): SceneBuffers {
    return new SceneBuffers(this.device, this.quality, this.buildGeometry);
  }

  private addPasses(graph: RenderGraph, frame: FrameContext): void {
    // 切镜头、跳时刻时引擎让帧号归零
    this.framesSinceCut = frame.frameIndex === 0 ? 0 : this.framesSinceCut + 1;
    const isCut = this.framesSinceCut === 0;
    this.scene.update(graph, this.source, this.exposureChange(frame), isCut);
    const economy = this.economyOf(frame);
    this.probes.update(graph, frame, isCut, economy);

    const { shared } = graph;
    shared.diffuseIndirect =
      this.gather?.addPasses(graph, frame, this.framesSinceCut, economy) ?? this.probes.resolveDiffuse(graph);
    if (this.quality.occlusion) shared.ambientOcclusion = addAmbientOcclusion(graph, this.quality.occlusion);
    shared.specularIndirect = this.reflections.addPasses(graph, frame, this.framesSinceCut, economy);
  }

  private economyOf(frame: FrameContext): EconomySettings {
    const { economies } = this.quality;
    return economies[Math.min(frame.economy, economies.length - 1)];
  }

  /** EV100 每高一档亮度减半；镜头自己的曝光偏移前后两帧相同，抵消掉了。 */
  private exposureChange({ weather }: FrameContext): number {
    const { exposure } = weather.state;
    const change = this.framesSinceCut === 0 ? 1 : 2 ** (this.previousExposure - exposure);
    this.previousExposure = exposure;
    return change;
  }
}
