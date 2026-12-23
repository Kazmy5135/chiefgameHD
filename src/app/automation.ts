import { type ContentLibrary, type Engine, type TextureRecord } from '#engine';
import { type ExhibitConfig, listExhibits, showExhibit, viewExhibit } from '../plugins/creatures/index.ts';
import { shaderSources } from './bundle.ts';
import { playLive, type LiveReport } from './liveProbe.ts';
import { listShaderVariants } from './shaderVariants.ts';

/** 工具脚本在页面里调用的接口，挂在 window.automation 上。 */
export interface Automation {
  readonly adapter: { vendor: string; architecture: string; description: string; isFallback: boolean };
  readonly shots: string[];
  /** 渲染一张截图，返回 PNG 的 data URL。weatherTime 省略时用机位自己的。 */
  capture(request: CaptureRequest): Promise<string>;
  /** 从头加载、跳到某一刻，换上要录的怪，准备一帧帧录。 */
  startClip(request: ClipRequest): Promise<void>;
  /** 往下播 elapsed 秒，返回这一帧的 JPEG data URL。 */
  nextFrame(elapsed: number): Promise<string>;
  /** 正常播放 frames 帧，返回显卡用了多久。 */
  measure(frames: number): Promise<GpuTimings>;
  /** 换机位、天气或怪，接着实时播几秒，返回最长的一次停顿。 */
  playLive(change: LiveChange, seconds: number): Promise<LiveReport>;
  /** 常驻贴图占的显存，从大到小。 */
  textures(): { readonly budget: number; readonly total: number; readonly records: readonly TextureRecord[] };
  /** 编译全部 WGSL 文件的全部变体，返回变体数和错误。 */
  compileShaders(): Promise<{ readonly count: number; readonly errors: readonly string[] }>;
  /** 打开页面到现在，场景真正用到了哪些配置和着色器。 */
  usedFiles(): UsedFiles;
  /** 校验错误和着色器编译错误，应当为空。 */
  errors(): Promise<string[]>;
}

export interface GpuTimings {
  /** 整帧，毫秒。 */
  readonly frame: number;
  /** 逐 pass，毫秒。会重叠，加起来不等于整帧。 */
  readonly passes: Readonly<Record<string, number>>;
}

export interface UsedFiles {
  readonly content: readonly string[];
  /** 列过的目录：里面多一个少一个文件也会影响场景。 */
  readonly listings: readonly string[];
  readonly shaders: readonly string[];
}

export interface CaptureRequest {
  readonly shot: string;
  readonly weatherTime?: number;
  readonly width: number;
  readonly height: number;
}

/** 换到某个机位、天气的某一秒，或者让展台演某个动作。 */
export type LiveChange =
  | { readonly shot: string }
  | { readonly weatherTime: number }
  | { readonly creature: string; readonly show: string };

export interface ClipRequest {
  /** 省略时用场景默认机位的时刻。 */
  readonly weatherTime?: number;
  readonly width: number;
  readonly height: number;
  readonly exhibit: {
    /** 怪的目录名。 */
    readonly creature: string;
    /** 清单里的中文名，或者动作名、状态名。 */
    readonly show: string;
    /** 从哪边看，度，0 是正对它的脸。 */
    readonly yaw: number;
    readonly pitch: number;
    /** 比清单里的机位近几倍。 */
    readonly zoom: number;
  };
}

declare global {
  interface Window {
    automation?: Automation;
    /** 启动失败的原因。 */
    startupError?: string;
  }
}

/** 无头 Chrome 只在有提交时派发 WebGPU 的异步回调；定时空提交，等结果的脚本才不会卡死。 */
const HEARTBEAT_MS = 50;
/** 实时播放用的画布大小；截图、录像时各自另定。 */
const LIVE_SIZE = { width: 1920, height: 1080 };
const JPEG_QUALITY = 0.92;
/** 换上展台的怪画几帧才稳，时域效果也够收敛。 */
const ENTER_FRAMES = 12;

export function createAutomation(
  engine: Engine,
  content: ContentLibrary,
  canvas: HTMLCanvasElement,
  scene: string,
): Automation {
  Object.assign(canvas, LIVE_SIZE);
  window.setInterval(() => engine.gpu.device.queue.submit([]), HEARTBEAT_MS);
  const { vendor, architecture, description, isFallbackAdapter } = engine.gpu.adapter;
  let follow = (): void => {};
  return {
    adapter: { vendor, architecture, description, isFallback: isFallbackAdapter },
    shots: Object.keys(engine.shots),
    async capture({ shot, weatherTime, width, height }) {
      Object.assign(canvas, { width, height });
      await engine.stage(scene, shot, weatherTime);
      // 必须紧接着渲染取图，等到下一帧画布内容就没了
      const image = canvas.toDataURL('image/png');
      await engine.gpu.device.queue.onSubmittedWorkDone();
      return image;
    },
    async startClip({ weatherTime, width, height, exhibit }) {
      Object.assign(canvas, { width, height });
      await engine.loadScene(scene);
      const moment = weatherTime ?? engine.shots[engine.defaultShot].weatherTime;
      follow = placeExhibit(engine, content, exhibit);
      // 先走一遍让展台放上新的、模型载完，它才会进场
      await engine.settleAt(moment);
      await engine.settleAt(moment);
      // 重新放一只，从头演起；模型载过了，几帧就进场
      follow = placeExhibit(engine, content, exhibit);
      for (let i = 0; i < ENTER_FRAMES; i++) {
        follow();
        engine.frame(1 / 60);
        await engine.gpu.device.queue.onSubmittedWorkDone();
      }
    },
    async nextFrame(elapsed) {
      follow();
      engine.frame(elapsed);
      const image = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
      await engine.gpu.device.queue.onSubmittedWorkDone();
      return image;
    },
    async measure(frames) {
      const { queue } = engine.gpu.device;
      // 留两帧在途，显卡不会闲下来降频，耗时才接近正常播放
      let inFlight = [queue.onSubmittedWorkDone(), queue.onSubmittedWorkDone()];
      for (let i = 0; i < frames; i++) {
        engine.frame(1 / 60);
        await inFlight[0];
        inFlight = [inFlight[1], queue.onSubmittedWorkDone()];
      }
      const { frameMilliseconds, milliseconds } = engine.renderer.timer;
      return { frame: frameMilliseconds, passes: Object.fromEntries(milliseconds) };
    },
    playLive(change, seconds) {
      applyChange(engine, content, change);
      return playLive(engine, seconds);
    },
    textures() {
      const { budget, total, records } = engine.textures.usage;
      return { budget, total, records };
    },
    async compileShaders() {
      const variants = listShaderVariants(shaderSources);
      // 另开一份来编译，不和场景真正用到的混在一起
      const shaders = engine.shaders.fork();
      for (const variant of variants) shaders.program(variant);
      return { count: variants.length, errors: await shaders.collectErrors() };
    },
    usedFiles() {
      const { files, listings } = content.used;
      return { content: [...files], listings: [...listings], shaders: [...engine.shaders.usedFiles] };
    },
    errors: async () => [...engine.gpu.errors, ...(await engine.shaders.collectErrors())],
  };
}

function applyChange(engine: Engine, content: ContentLibrary, change: LiveChange): void {
  if ('shot' in change) engine.selectShot(change.shot);
  else if ('weatherTime' in change)
    engine.weather.offset += change.weatherTime - engine.weather.phase(engine.clock.time);
  else placeExhibit(engine, content, { ...change, yaw: 35, pitch: 10, zoom: 1 })();
}

/** 换上要看的怪，返回让机位对准它的函数，每帧调一次。 */
function placeExhibit(
  engine: Engine,
  content: ContentLibrary,
  { creature, show, yaw, pitch, zoom }: ClipRequest['exhibit'],
): () => void {
  const { world } = engine;
  const found = listExhibits(content).find(({ id }) => id === creature);
  if (!found) throw new Error(`没有怪物 ${creature} 的展示清单`);
  const { view, items } = found;
  const listed = items.find((item) => item.label === show || item.exhibit.show === show);
  const exhibit: ExhibitConfig = listed?.exhibit ?? { ...items[0].exhibit, show };
  showExhibit(world, exhibit);
  const near = { ...found, view: { ...view, distance: view.distance / zoom } };
  return () => {
    engine.camera = { ...engine.camera, ...viewExhibit(world, near, { yaw, pitch }) };
  };
}
