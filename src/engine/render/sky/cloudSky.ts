import { FIXED_STEP } from '../../core/clock.ts';
import type { UniformValues } from '../../gpu/structLayout.ts';
import type { GraphTexture, RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';
import { cloudLayerAt, driftedBy } from './cloudLayer.ts';

const FORMAT: GPUTextureFormat = 'rg11b10ufloat';
/** 每帧横着隔 16 个、竖着隔 8 个像素画一个，128 帧画完一轮。隔着画，每帧里云多云少都差不多，耗时才平稳。 */
const STRIDE = [16, 8] as const;
const ROUND_FRAMES = STRIDE[0] * STRIDE[1];
/** 一轮画完、再完全显出来要两轮。云按那一刻的天气画，看起来就不滞后。 */
const LEAD_SECONDS = 2 * ROUND_FRAMES * FIXED_STEP;
const WORKGROUP = 8;
const NOISE_SIZE = 128;
/** 最糊的一级还剩多少像素宽：每个像素约 7 度，只看得出哪边亮。 */
const BLURRED_SIZE = 24;

/** 一张朝上半球的天空贴图，和它画的是哪一刻的云。 */
interface SkyMap {
  readonly texture: GPUTexture;
  time: number;
}

/**
 * 云层天空。云变得慢，不必每帧全算：分很多帧画进一张贴图，画完一轮就顶替旧的；
 * 新旧两张慢慢过渡，并按风把它们推到现在的位置，看起来一直在连续地动。
 * 背景、倒影、全局光照都读这张贴图，见 engine/shaders/sky.wgsl。
 */
export class CloudSky {
  private readonly size: number;
  private readonly mipCount: number;
  private readonly noise: GPUTexture;
  private previous: SkyMap;
  private current: SkyMap;
  private next: SkyMap;
  /** 正在画的这一轮用的云层参数。 */
  private layer: UniformValues = {};
  /** 这一轮画到第几帧。 */
  private progress = 0;
  private isNoiseBaked = false;

  constructor(device: GPUDevice, size: number) {
    this.size = size;
    this.mipCount = 1 + Math.floor(Math.log2(size / BLURRED_SIZE));
    const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING;
    this.noise = device.createTexture({
      label: 'sky.noise',
      format: 'rgba8unorm',
      size: [NOISE_SIZE, NOISE_SIZE, NOISE_SIZE],
      dimension: '3d',
      usage,
    });
    const createMap = (label: string): SkyMap => ({
      texture: device.createTexture({
        label,
        format: FORMAT,
        size: [size, size],
        mipLevelCount: this.mipCount,
        usage,
      }),
      time: 0,
    });
    this.previous = createMap('sky.a');
    this.current = createMap('sky.b');
    this.next = createMap('sky.c');
  }

  /** 排在所有用到天空的 pass 之前。 */
  addPasses(graph: RenderGraph, { frameIndex, weather, time }: FrameContext): void {
    const noise = graph.external('sky.noise', this.noise);
    if (!this.isNoiseBaked) bakeNoise(graph, noise);
    this.isNoiseBaked = true;
    const maps = [this.previous, this.current, this.next];
    const targets = new Map(maps.map((map) => [map, graph.external(map.texture.label, map.texture)]));

    // 切镜头、跳时刻后旧图都作废，两张都一次画完
    if (frameIndex === 0) {
      this.layer = cloudLayerAt(weather, time);
      this.progress = 0;
      for (const map of [this.previous, this.current]) {
        map.time = time;
        this.draw(graph, targets.get(map)!, noise, [1, 1], [0, 0]);
        this.buildMips(graph, targets.get(map)!);
      }
    }
    if (this.progress === 0) {
      this.next.time = time + LEAD_SECONDS;
      this.layer = cloudLayerAt(weather, this.next.time);
    }
    this.drawNextPart(graph, targets.get(this.next)!, noise);

    const { clouds, state } = weather;
    graph.shared.skyMap = targets.get(this.current)!;
    graph.shared.skyMapPrevious = targets.get(this.previous)!;
    graph.shared.skyBlend = {
      drift: driftedBy(clouds.drift, time - this.current.time),
      previousDrift: driftedBy(clouds.drift, time - this.previous.time),
      height: state.cloudBase + clouds.thickness / 2,
      weight: this.progress / ROUND_FRAMES,
      blurredLevel: this.mipCount - 1,
      lighting: clouds.brightness.lighting,
    };
  }

  private drawNextPart(graph: RenderGraph, target: GraphTexture, noise: GraphTexture): void {
    const offset = [this.progress % STRIDE[0], Math.floor(this.progress / STRIDE[0])];
    this.draw(graph, target, noise, STRIDE, offset);
    this.progress++;
    if (this.progress < ROUND_FRAMES) return;
    this.buildMips(graph, target);
    [this.previous, this.current, this.next] = [this.current, this.next, this.previous];
    this.progress = 0;
  }

  private draw(
    graph: RenderGraph,
    target: GraphTexture,
    cloudNoise: GraphTexture,
    stride: readonly [number, number],
    offset: readonly number[],
  ): void {
    const [x, y] = stride.map((step) => Math.ceil(this.size / step / WORKGROUP));
    graph.compute({
      name: 'sky.clouds',
      shader: { path: 'engine/render/shaders/sky/render_clouds.wgsl' },
      bindings: {
        layer: this.layer,
        cloudNoise,
        lattice: { stride, offset },
        output: target.view({ mip: 0 }),
      },
      dispatch: { groups: [x, y, 1] },
    });
  }

  private buildMips(graph: RenderGraph, target: GraphTexture): void {
    for (let mip = 1; mip < this.mipCount; mip++) {
      const output = target.view({ mip });
      graph.compute({
        name: 'sky.mips',
        shader: { path: 'engine/render/shaders/sky/downsample.wgsl' },
        bindings: { source: target.view({ mip: mip - 1 }), output },
        dispatch: { over: output },
      });
    }
  }
}

function bakeNoise(graph: RenderGraph, output: GraphTexture): void {
  graph.compute({
    name: 'sky.noise',
    shader: { path: 'engine/render/shaders/sky/bake_noise.wgsl' },
    bindings: { output },
    dispatch: { over: output },
  });
}
