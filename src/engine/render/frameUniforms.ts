import { mat4, vec3, type Mat4 } from 'wgpu-matrix';
import type { PipelineCache } from '../gpu/pipelineCache.ts';
import type { ShaderLibrary } from '../gpu/shaderLibrary.ts';
import { StructBuffer, type StructLayout } from '../gpu/structLayout.ts';
import type { UniformArena } from '../gpu/uniformArena.ts';
import type { Levels } from '../scene/levels.ts';
import type { WeatherState } from '../weather/weather.ts';
import { Frustum, type CameraState, type View } from './view.ts';

/** 一帧里所有视角共用的部分。 */
export interface FrameState {
  readonly width: number;
  readonly height: number;
  readonly time: number;
  readonly dt: number;
  readonly frameIndex: number;
  readonly exposure: number;
  /** 是上一帧的几倍。 */
  readonly exposureChange: number;
  readonly weather: WeatherState;
  readonly levels: Levels;
}

interface ViewOptions {
  /** 亚像素抖动，单位像素。 */
  readonly jitter?: readonly [number, number];
  readonly previousViewProjection?: Mat4;
}

/** 填 frame.wgsl 的 Frame，生成组 0。 */
export class FrameUniforms {
  private readonly device: GPUDevice;
  private readonly pipelines: PipelineCache;
  private readonly arena: UniformArena;
  private readonly layout: StructLayout;
  private readonly samplers: readonly GPUSampler[];
  private readonly groups = new Map<GPUBufferBinding, GPUBindGroup>();

  constructor(device: GPUDevice, shaders: ShaderLibrary, pipelines: PipelineCache, arena: UniformArena) {
    this.device = device;
    this.pipelines = pipelines;
    this.arena = arena;
    this.layout = shaders.program({ path: 'engine/shaders/frame.wgsl' }).reflection.struct('Frame');
    this.samplers = createSamplers(device);
  }

  createView(camera: CameraState, state: FrameState, options: ViewOptions = {}): View {
    const stable = mat4.multiply(camera.projection, camera.view);
    const [jitterX, jitterY] = options.jitter ?? [0, 0];
    const jitter = mat4.translation([(2 * jitterX) / state.width, (-2 * jitterY) / state.height, 0]);
    const viewProjection = mat4.multiply(jitter, stable);
    const data = new StructBuffer(this.layout).setAll({
      viewProjection,
      inverseViewProjection: mat4.inverse(viewProjection),
      stableViewProjection: stable,
      previousViewProjection: options.previousViewProjection ?? stable,
      view: camera.view,
      cameraPosition: camera.position,
      // 反向无穷远投影的 [3][2] 就是近平面距离
      near: camera.projection[14],
      resolution: [state.width, state.height],
      inverseResolution: [1 / state.width, 1 / state.height],
      time: state.time,
      deltaTime: state.dt,
      frameIndex: state.frameIndex,
      exposure: state.exposure,
      ...weatherUniforms(state.weather),
      waterLevel: state.levels.water,
      lowestGround: state.levels.lowestGround,
      jitter: [jitterX, jitterY],
      exposureChange: state.exposureChange,
      focus: camera.focus ? [...camera.focus.position, camera.focus.radius] : [0, 0, 0, 0],
    });
    const frameGroup = this.groupFor(this.arena.push(data.bytes));
    const { position, reach } = camera;
    const within = reach === undefined ? undefined : [position[0], position[1], position[2], reach];
    return { ...camera, viewProjection: stable, frustum: new Frustum(stable, within), frameGroup };
  }

  /** 每帧各视角写在哪几段差不多是固定的，同一段的组留着用。 */
  private groupFor(uniforms: GPUBufferBinding): GPUBindGroup {
    let group = this.groups.get(uniforms);
    if (!group) {
      const resources: GPUBindingResource[] = [uniforms, ...this.samplers];
      group = this.device.createBindGroup({
        layout: this.pipelines.frameLayout,
        entries: resources.map((resource, binding) => ({ binding, resource })),
      });
      this.groups.set(uniforms, group);
    }
    return group;
  }
}

function weatherUniforms(weather: WeatherState): Record<string, number | ArrayLike<number>> {
  const { sunColor, sunIlluminance } = weather;
  return {
    sunDirection: vec3.normalize(weather.sunDirection),
    sunIlluminance: sunColor.map((channel) => channel * sunIlluminance),
    rain: weather.rain,
    wetness: weather.wetness,
    steam: weather.steam,
    fogDensity: weather.fogDensity,
    fogColor: weather.fogColor,
    fogHeight: weather.fogHeight,
    wind: weather.wind,
  };
}

/** 顺序与 frame.wgsl 的绑定 1–5 一致。 */
function createSamplers(device: GPUDevice): GPUSampler[] {
  const linear = { magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' } as const;
  const repeat = { addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' } as const;
  return [
    device.createSampler(linear),
    device.createSampler({ ...linear, ...repeat }),
    device.createSampler(),
    device.createSampler({ ...linear, ...repeat, maxAnisotropy: 8 }),
    device.createSampler({ ...linear, compare: 'greater-equal' }),
  ];
}
