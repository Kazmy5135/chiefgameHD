import { roundUp } from './structLayout.ts';

const ALIGNMENT = 256;

/** 每帧的小块 uniform 数据集中放在一个大缓冲里，提交前一次写入显存。 */
export class UniformArena {
  private readonly device: GPUDevice;
  private readonly buffer: GPUBuffer;
  private readonly staging: Uint8Array<ArrayBuffer>;
  private used = 0;

  constructor(device: GPUDevice, capacity = 1 << 20) {
    this.device = device;
    this.staging = new Uint8Array(capacity);
    this.buffer = device.createBuffer({
      label: 'uniform arena',
      size: capacity,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
  }

  push(bytes: ArrayBuffer): GPUBufferBinding {
    const offset = this.used;
    const size = roundUp(bytes.byteLength, 16);
    this.used = roundUp(offset + size, ALIGNMENT);
    if (this.used > this.staging.byteLength) throw new Error('每帧 uniform 总量超出 UniformArena 容量');
    this.staging.set(new Uint8Array(bytes), offset);
    return { buffer: this.buffer, offset, size };
  }

  /** 在 queue.submit 之前调用。 */
  flush(): void {
    this.device.queue.writeBuffer(this.buffer, 0, this.staging, 0, this.used);
    this.used = 0;
  }
}
