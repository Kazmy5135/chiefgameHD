/** 队列开头的派发参数和计数，字节。 */
const HEADER_BYTES = 16;

/** 要追的光线排成的队，兼作间接派发的参数，格式见 shaders/common/fill_ray_queue.wgsl。 */
export class RayQueue {
  private readonly device: GPUDevice;
  private readonly label: string;
  private buffer: GPUBuffer | undefined;

  constructor(device: GPUDevice, label: string) {
    this.device = device;
    this.label = label;
  }

  /** 清空，最多装得下 capacity 条。派发的组数从 0 开始，由着色器往上加。 */
  emptied(capacity: number): GPUBuffer {
    const size = HEADER_BYTES + capacity * 4;
    if (this.buffer?.size !== size) {
      this.buffer?.destroy();
      const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST;
      this.buffer = this.device.createBuffer({ label: this.label, size, usage });
    }
    this.device.queue.writeBuffer(this.buffer, 0, new Uint32Array([0, 1, 1, 0]));
    return this.buffer;
  }
}
