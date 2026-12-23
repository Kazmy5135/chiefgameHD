import type { Bindings, FrameContext, GraphTexture, RenderGraph } from '#engine';
import type { LightingGiQuality } from '../quality.ts';
import { CASCADES, IRRADIANCE_TILE, TOTAL_PROBES, VISIBILITY_TILE, atlasSize } from './probeLayout.ts';
import { ProbeScheduler, type ProbePlan } from './probeScheduler.ts';

const SHADERS = 'plugins/lighting-gi/shaders/probes';
/** 与 shaders/probes/texels.wgsl 一致。 */
const PROBE_TEXEL_WORDS = 268;
const STATE_BYTES = 16;
const HIT_BYTES = 16;

/** 给雾和粒子用的辐照度体：以相机为中心，按体素对齐。 */
const VOLUME_COUNTS = [48, 20, 48] as const;
const VOXEL_SIZE = 1.6;

/** 探针网格：每帧更新一部分，并交出全引擎共用的间接光。 */
export class ProbeVolume {
  private readonly device: GPUDevice;
  private readonly quality: LightingGiQuality;
  private readonly scheduler: ProbeScheduler;
  private readonly irradiance: GPUTexture;
  private readonly visibility: GPUTexture;
  private readonly states: GPUBuffer;
  private readonly updates: GPUBuffer;

  constructor(device: GPUDevice, quality: LightingGiQuality) {
    this.device = device;
    this.quality = quality;
    this.scheduler = new ProbeScheduler({
      steady: quality.probesPerFrame,
      cold: quality.coldProbesPerFrame,
    });
    this.irradiance = createAtlas(device, 'gi.probeIrradiance', 'rgba16float', IRRADIANCE_TILE);
    this.visibility = createAtlas(device, 'gi.probeVisibility', 'rg16float', VISIBILITY_TILE);
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    this.states = device.createBuffer({ label: 'gi.probeStates', size: TOTAL_PROBES * STATE_BYTES, usage });
    const capacity = Math.max(quality.probesPerFrame, quality.coldProbesPerFrame);
    this.updates = device.createBuffer({ label: 'gi.probeUpdates', size: capacity * 4, usage });
  }

  /** 登记本帧的探针更新。之后的 pass 都能按名字取到探针。 */
  update(graph: RenderGraph, frame: FrameContext, isCut: boolean): void {
    if (isCut) this.scheduler.reset();
    const plan = this.scheduler.plan(frame.view.position);
    this.upload(plan);
    Object.assign(graph.shared, {
      probeIrradiance: graph.external('gi.probeIrradiance', this.irradiance),
      probeVisibility: graph.external('gi.probeVisibility', this.visibility),
      probeStates: this.states,
      probeGrid: { cascades: plan.cascades },
    } satisfies Bindings);
    this.addUpdatePasses(graph, plan.updates.length, this.scheduler.blendWeights(frame.dt));
  }

  /** 漫反射间接光：每个像素查一次探针。 */
  resolveDiffuse(graph: RenderGraph): GraphTexture {
    const output = graph.texture('gi.diffuse', { format: 'rgba16float', size: 'full' });
    graph.compute({
      name: 'gi.diffuse',
      shader: { path: `${SHADERS}/diffuse.wgsl` },
      bindings: { output },
      dispatch: { over: output },
    });
    return output;
  }

  /** 全场辐照度体，写进共享资源 irradiance*。 */
  resolveVolume(graph: RenderGraph, camera: ArrayLike<number>): void {
    const origin = VOLUME_COUNTS.map(
      (count, axis) => (Math.round(camera[axis] / VOXEL_SIZE) - count / 2) * VOXEL_SIZE,
    );
    // 水面以下不需要，竖直方向从水面往上铺
    origin[1] = Math.max(origin[1], -VOXEL_SIZE);
    const [width, height, layers] = VOLUME_COUNTS;
    const channel = (name: string): GraphTexture =>
      graph.texture(name, { format: 'rgba16float', size: [width, height], layers, dimension: '3d' });
    const [outputR, outputG, outputB] = ['gi.irradianceR', 'gi.irradianceG', 'gi.irradianceB'].map(channel);
    graph.compute({
      name: 'gi.volume',
      shader: { path: `${SHADERS}/volume.wgsl` },
      bindings: { params: { origin, voxelSize: VOXEL_SIZE }, outputR, outputG, outputB },
      dispatch: { over: outputR },
    });
    Object.assign(graph.shared, {
      irradianceR: outputR,
      irradianceG: outputG,
      irradianceB: outputB,
      irradianceVolume: { origin, size: VOLUME_COUNTS.map((count) => count * VOXEL_SIZE) },
    } satisfies Bindings);
  }

  private upload({ updates, invalidated }: ProbePlan): void {
    const { queue } = this.device;
    const empty = new Float32Array(STATE_BYTES / 4);
    if (invalidated.length === TOTAL_PROBES) {
      queue.writeBuffer(this.states, 0, new Float32Array((TOTAL_PROBES * STATE_BYTES) / 4));
    } else {
      for (const index of invalidated) queue.writeBuffer(this.states, index * STATE_BYTES, empty);
    }
    queue.writeBuffer(this.updates, 0, updates);
  }

  private addUpdatePasses(graph: RenderGraph, count: number, blendWeights: number[]): void {
    const { raysPerProbe } = this.quality;
    const defines = { RAYS_PER_PROBE: raysPerProbe };
    const probeUpdates = this.updates;
    const probeHits = graph.buffer('gi.probeHits', this.capacity * raysPerProbe * HIT_BYTES);
    const probeTexels = graph.buffer('gi.probeTexels', this.capacity * PROBE_TEXEL_WORDS * 4);
    const dispatch = { groups: [count, 1, 1] } as const;
    graph.compute({
      name: 'gi.probeTrace',
      shader: { path: `${SHADERS}/trace.wgsl`, defines },
      bindings: { probeUpdates, probeHits },
      dispatch,
    });
    graph.compute({
      name: 'gi.probeBlend',
      shader: { path: `${SHADERS}/blend.wgsl`, defines },
      bindings: { params: { blendWeights }, probeUpdates, probeHits, probeTexels },
      dispatch,
    });
    graph.compute({
      name: 'gi.probePublish',
      shader: { path: `${SHADERS}/publish.wgsl` },
      bindings: {
        probeUpdates,
        probeTexels,
        irradianceOutput: graph.shared.probeIrradiance,
        visibilityOutput: graph.shared.probeVisibility,
      },
      dispatch,
    });
  }

  private get capacity(): number {
    return this.updates.size / 4;
  }
}

function createAtlas(device: GPUDevice, label: string, format: GPUTextureFormat, tile: number): GPUTexture {
  const [width, height] = atlasSize(tile);
  return device.createTexture({
    label,
    format,
    size: [width, height, CASCADES],
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
  });
}
