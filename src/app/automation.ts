import type { Engine, TextureRecord } from '#engine';
import { shaderSources } from './bundle.ts';
import { listShaderVariants } from './shaderVariants.ts';

/** 工具脚本在页面里调用的接口，挂在 window.automation 上。 */
export interface Automation {
  readonly adapter: { vendor: string; architecture: string; description: string; isFallback: boolean };
  readonly shots: string[];
  /** 渲染一张截图，返回 PNG 的 data URL。weatherTime 省略时用机位自己的。 */
  capture(request: CaptureRequest): Promise<string>;
  /** 正常播放 frames 帧，返回逐 pass 毫秒数。 */
  measure(frames: number): Promise<Record<string, number>>;
  /** 常驻贴图占的显存，从大到小。 */
  textures(): { readonly budget: number; readonly total: number; readonly records: readonly TextureRecord[] };
  /** 编译全部 WGSL 文件的全部变体，返回变体数；错误从 errors 取。 */
  compileShaders(): number;
  /** 校验错误和着色器编译错误，应当为空。 */
  errors(): Promise<string[]>;
}

export interface CaptureRequest {
  readonly shot: string;
  readonly weatherTime?: number;
  readonly width: number;
  readonly height: number;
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

export function createAutomation(engine: Engine, canvas: HTMLCanvasElement, scene: string): Automation {
  window.setInterval(() => engine.gpu.device.queue.submit([]), HEARTBEAT_MS);
  const { vendor, architecture, description, isFallbackAdapter } = engine.gpu.adapter;
  return {
    adapter: { vendor, architecture, description, isFallback: isFallbackAdapter },
    shots: Object.keys(engine.shots),
    async capture({ shot, weatherTime, width, height }) {
      Object.assign(canvas, { width, height });
      // 每张都从头加载，结果只取决于参数，不受之前截过什么影响
      await engine.loadScene(scene);
      const { weatherTime: preset } = engine.selectShot(shot);
      await engine.settleAt(weatherTime ?? preset);
      // 必须紧接着渲染取图，等到下一帧画布内容就没了
      const image = canvas.toDataURL('image/png');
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
      return Object.fromEntries(engine.renderer.timer.milliseconds);
    },
    textures() {
      const { budget, total, records } = engine.textures.usage;
      return { budget, total, records };
    },
    compileShaders() {
      const variants = listShaderVariants(shaderSources);
      for (const variant of variants) engine.shaders.program(variant);
      return variants.length;
    },
    errors: async () => [...engine.gpu.errors, ...(await engine.shaders.collectErrors())],
  };
}
