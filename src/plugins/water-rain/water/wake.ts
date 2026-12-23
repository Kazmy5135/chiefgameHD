import type { FrameContext, GraphTexture, RenderGraph } from '#engine';
import { ADDITIVE } from '../blend.ts';
import type { WaterProfile } from '../config/waterProfile.ts';
import type { WaterRainQuality } from '../quality.ts';
import type { DripEmitter, DripPass } from '../rain/dripSprites.ts';
import { placeWakeWindow, wakeSteps, type WakeWindow } from './wakeWindow.ts';
import type { WaterPush } from './waterScene.ts';

/** 一滴檐口水砸出的竖直速度，米/秒。 */
const DRIP_IMPACT = 0.09;

/** 物体和滴水推出来的波，在跟着相机走的窗口里实时模拟。 */
export class Wake {
  private readonly size: number;
  private readonly cell: number;
  private previousWindow: WakeWindow | undefined;

  constructor(quality: WaterRainQuality) {
    this.size = quality.wakeSize;
    this.cell = quality.wakeCell;
  }

  reset(): void {
    this.previousWindow = undefined;
  }

  /** 这一帧窗口的位置，画水面时要用。 */
  uniforms(): { readonly wakeOrigin: readonly number[]; readonly wakeExtent: number } {
    const [x, z] = this.previousWindow?.origin ?? [0, 0];
    return { wakeOrigin: [x * this.cell, z * this.cell], wakeExtent: this.size * this.cell };
  }

  register(
    graph: RenderGraph,
    frame: FrameContext,
    profile: WaterProfile['wake'],
    pushes: readonly WaterPush[],
    drips: readonly DripEmitter[],
  ): void {
    const { view, dt } = frame;
    // 观察矩阵第三行是相机背后的方向。
    const forward = [-view.view[2], -view.view[10]] as const;
    const window = placeWakeWindow(view.position, forward, this.size, this.cell);
    const steps = wakeSteps(dt, profile.speed, this.cell);
    const size = [this.size, this.size] as const;
    const format = 'rgba32float';
    const history = graph.history('water.wake', { format, size });
    const force = this.drawForce(graph, window, pushes, drips);

    let source = history.previous;
    // 历史无效时把上一步的窗口放到天边，着色器就把整块当成静水。
    let sourceOrigin = history.valid && this.previousWindow ? this.previousWindow.origin : [1e8, 1e8];
    for (let step = 0; step < steps.count; step++) {
      const isLast = step === steps.count - 1;
      const output = isLast ? history.current : graph.texture(`water.wakeStep${step}`, { format, size });
      graph.compute({
        name: 'water.wake',
        shader: { path: 'plugins/water-rain/shaders/simulate/wake_step.wgsl' },
        bindings: {
          wake: {
            ...this.windowUniforms(window),
            ...profile,
            previousOrigin: sourceOrigin,
            dt: steps.dt,
            // 推力是这一帧的总冲量，只在第一步加。
            impulse: step === 0 ? 1 : 0,
          },
          previous: source,
          force,
          output,
        },
        dispatch: { over: output },
      });
      source = output;
      sourceOrigin = window.origin;
    }
    this.previousWindow = window;
    graph.shared.wakeMap = history.current;
  }

  /** 只为提前编管线：照有滴水时的样子登记受力。 */
  rehearse(graph: RenderGraph, drips: readonly DripEmitter[]): void {
    this.drawForce(graph, this.previousWindow ?? { origin: [0, 0] }, [], drips);
  }

  private windowUniforms(window: WakeWindow): Record<string, number | readonly number[]> {
    return { origin: window.origin, cell: this.cell };
  }

  private drawForce(
    graph: RenderGraph,
    window: WakeWindow,
    pushes: readonly WaterPush[],
    drips: readonly DripEmitter[],
  ): GraphTexture {
    const force = graph.texture('water.wakeForce', { format: 'r16float', size: [this.size, this.size] });
    const wake = this.windowUniforms(window);
    const bodies = { path: 'plugins/water-rain/shaders/simulate/wake_bodies.wgsl' };
    graph.raster({
      name: 'water.wakeForce',
      shader: bodies,
      bindings: { wake, bodies: { size: this.size, items: pushes.flat() } },
      color: [{ target: force, clear: { r: 0, g: 0, b: 0, a: 0 } }],
      draw: ({ encoder, setPipeline }) => {
        setPipeline({ shader: bodies, blend: ADDITIVE, topology: 'triangle-strip' });
        if (pushes.length > 0) encoder.draw(4, pushes.length);
      },
    });
    const landing: DripPass = {
      name: 'water.wakeForce',
      shader: 'simulate/wake_drips.wgsl',
      blend: ADDITIVE,
      color: { target: force },
      bindings: { wake, dripForce: { size: this.size, impact: DRIP_IMPACT } },
    };
    for (const emitter of drips) emitter.drawSprites(graph, landing);
    return force;
  }
}
