import type { FrameContext, RenderFeature, RenderGraph } from '#engine';
import { DiffuseGather } from './gather/diffuseGather.ts';
import { addAmbientOcclusion } from './occlusion/ambientOcclusion.ts';
import { ProbeVolume } from './probes/probeVolume.ts';
import type { LightingGiQuality } from './quality.ts';
import { Reflections } from './reflections/reflections.ts';
import { SceneBuffers } from './trace/sceneBuffers.ts';
import type { TraceSource } from './trace/traceSource.ts';

/** 每帧从引擎取的、FrameContext 里还没有的东西。 */
export interface FrameSource {
  scene(frame: FrameContext): TraceSource;
  /** 这一帧切了镜头或跳了时刻，历史全部作废。 */
  isCut(frame: FrameContext): boolean;
}

/** 间接光的总流程：更新光追场景和探针，再依次交出漫反射、环境遮蔽、反射、辐照度体。 */
export class GlobalIllumination implements RenderFeature {
  readonly name = 'gi';
  readonly stages: RenderFeature['stages'] = { indirect: (graph, frame) => this.addPasses(graph, frame) };
  private readonly quality: LightingGiQuality;
  private readonly source: FrameSource;
  private readonly scene: SceneBuffers;
  private readonly probes: ProbeVolume;
  private readonly gather: DiffuseGather | undefined;
  private readonly reflections: Reflections;
  private framesSinceCut = -1;

  constructor(device: GPUDevice, quality: LightingGiQuality, source: FrameSource) {
    this.quality = quality;
    this.source = source;
    this.scene = new SceneBuffers(device, { proxyError: quality.proxyError });
    this.probes = new ProbeVolume(device, quality);
    this.gather = quality.gather && new DiffuseGather(quality.gather);
    this.reflections = new Reflections(device, quality.reflections);
  }

  private addPasses(graph: RenderGraph, frame: FrameContext): void {
    const isFirst = this.framesSinceCut < 0;
    this.framesSinceCut = isFirst || this.source.isCut(frame) ? 0 : this.framesSinceCut + 1;
    this.scene.update(graph, this.source.scene(frame));
    this.probes.update(graph, frame, this.framesSinceCut === 0);
    this.probes.resolveVolume(graph, frame.view.position);

    const { shared } = graph;
    shared.diffuseIndirect =
      this.gather?.addPasses(graph, frame, this.framesSinceCut) ?? this.probes.resolveDiffuse(graph);
    if (this.quality.occlusion) shared.ambientOcclusion = addAmbientOcclusion(graph, this.quality.occlusion);
    shared.specularIndirect = this.reflections.addPasses(graph, frame, this.framesSinceCut);
  }
}
