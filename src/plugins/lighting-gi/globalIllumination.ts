import type { FrameContext, RenderFeature, RenderGraph } from '#engine';
import { DiffuseGather } from './gather/diffuseGather.ts';
import { addAmbientOcclusion } from './occlusion/ambientOcclusion.ts';
import { ProbeVolume } from './probes/probeVolume.ts';
import type { LightingGiQuality } from './quality.ts';
import { Reflections } from './reflections/reflections.ts';
import { SceneBuffers } from './trace/sceneBuffers.ts';
import type { TraceSource } from './trace/traceSource.ts';

/** 间接光的总流程：更新光追场景和探针，再依次交出漫反射、环境遮蔽、反射、辐照度体。 */
export class GlobalIllumination implements RenderFeature {
  readonly name = 'gi';
  readonly stages: RenderFeature['stages'] = { indirect: (graph, frame) => this.addPasses(graph, frame) };
  private readonly quality: LightingGiQuality;
  private readonly sourceOf: (frame: FrameContext) => TraceSource;
  private readonly scene: SceneBuffers;
  private readonly probes: ProbeVolume;
  private readonly gather: DiffuseGather | undefined;
  private readonly reflections: Reflections;
  private framesSinceCut = 0;
  private previousExposure = 0;

  constructor(device: GPUDevice, quality: LightingGiQuality, sourceOf: (frame: FrameContext) => TraceSource) {
    this.quality = quality;
    this.sourceOf = sourceOf;
    this.scene = new SceneBuffers(device, { proxyError: quality.proxyError });
    this.probes = new ProbeVolume(device, quality);
    this.gather = quality.gather && new DiffuseGather(quality.gather);
    this.reflections = new Reflections(device, quality.reflections);
  }

  private addPasses(graph: RenderGraph, frame: FrameContext): void {
    // 切镜头、跳时刻时引擎让帧号归零
    this.framesSinceCut = frame.frameIndex === 0 ? 0 : this.framesSinceCut + 1;
    this.scene.update(graph, this.sourceOf(frame), this.exposureChange(frame));
    this.probes.update(graph, frame, this.framesSinceCut === 0);
    this.probes.resolveVolume(graph, frame.view.position);

    const { shared } = graph;
    shared.diffuseIndirect =
      this.gather?.addPasses(graph, frame, this.framesSinceCut) ?? this.probes.resolveDiffuse(graph);
    if (this.quality.occlusion) shared.ambientOcclusion = addAmbientOcclusion(graph, this.quality.occlusion);
    shared.specularIndirect = this.reflections.addPasses(graph, frame, this.framesSinceCut);
  }

  /** EV100 每高一档亮度减半；镜头自己的曝光偏移前后两帧相同，抵消掉了。 */
  private exposureChange({ weather }: FrameContext): number {
    const { exposure } = weather.state;
    const change = this.framesSinceCut === 0 ? 1 : 2 ** (this.previousExposure - exposure);
    this.previousExposure = exposure;
    return change;
  }
}
