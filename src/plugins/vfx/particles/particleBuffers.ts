import type { EmitterFrame } from '../emitters/emitterPool.ts';

/** 与 WGSL 的 struct Particle、struct ParticleLight 一致。 */
const PARTICLE_BYTES = 64;
const PARTICLE_LIGHT_BYTES = 24;

/** 三组间接绘制参数，每组[顶点数, 个数, 起始顶点, 起始个体]。个数由 prepare_draw.wgsl 累加。 */
const DRAW_ARGUMENTS = new Uint32Array([6, 0, 0, 0, 6, 0, 0, 0, 6, 0, 0, 0]);
/** 各组在里面的字节偏移，次序和 prepare_draw.wgsl 的 GROUP_* 一致。 */
export const DRAW_OFFSETS = { haze: 0, smoke: 16, rest: 32 } as const;

/** 粒子系统跨帧的显存。 */
export class ParticleBuffers {
  readonly layers: GPUBuffer;
  readonly particles: GPUBuffer;
  readonly particleLights: GPUBuffer;
  readonly drawArguments: GPUBuffer;
  private readonly device: GPUDevice;
  private emitterBuffer: GPUBuffer;
  private blockBuffer: GPUBuffer;

  constructor(device: GPUDevice, layers: GPUBuffer, capacity: number) {
    this.device = device;
    this.layers = layers;
    this.particles = this.create('particles', capacity * PARTICLE_BYTES);
    this.particleLights = this.create('particleLights', capacity * PARTICLE_LIGHT_BYTES);
    this.drawArguments = this.create('drawArguments', DRAW_ARGUMENTS.byteLength, GPUBufferUsage.INDIRECT);
    this.emitterBuffer = this.create('emitters', 1 << 16);
    this.blockBuffer = this.create('blocks', 1 << 13);
  }

  get blocks(): GPUBuffer {
    return this.blockBuffer;
  }

  /** 某一步的发射器状态。 */
  emittersAt(step: number, { emitterStride }: EmitterFrame): GPUBufferBinding {
    return { buffer: this.emitterBuffer, offset: step * emitterStride, size: emitterStride };
  }

  /** 写入这一帧的发射器数据，并把绘制个数清零。都在提交之前生效。 */
  upload(frame: EmitterFrame): void {
    this.emitterBuffer = this.ensure(this.emitterBuffer, 'emitters', frame.emitters.byteLength);
    this.blockBuffer = this.ensure(this.blockBuffer, 'blocks', frame.blocks.byteLength);
    this.device.queue.writeBuffer(this.emitterBuffer, 0, frame.emitters);
    this.device.queue.writeBuffer(this.blockBuffer, 0, frame.blocks);
    this.device.queue.writeBuffer(this.drawArguments, 0, DRAW_ARGUMENTS);
  }

  /** 抹掉所有粒子，下一个场景的槽里不留旧的。 */
  clear(): void {
    const encoder = this.device.createCommandEncoder({ label: 'vfx.clear' });
    encoder.clearBuffer(this.particles);
    this.device.queue.submit([encoder.finish()]);
  }

  /** 不够大就换一个翻倍的；旧的等显卡用完由浏览器回收。 */
  private ensure(buffer: GPUBuffer, name: string, size: number): GPUBuffer {
    return buffer.size >= size ? buffer : this.create(name, 2 ** Math.ceil(Math.log2(size)));
  }

  private create(name: string, size: number, usage = 0): GPUBuffer {
    return this.device.createBuffer({
      label: `vfx.${name}`,
      size,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | usage,
    });
  }
}
