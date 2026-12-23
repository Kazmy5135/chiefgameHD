/** 每个 pass 的显卡耗时。结果晚几帧到，做了平滑；没有 timestamp-query 时什么都不做。 */
/** 超出的 pass 不计时。每个蒙皮网格占一个，怪物多的场景有两三百个。 */
const MAX_PASSES = 512;
const SMOOTHING = 0.1;

interface Readback {
  readonly buffer: GPUBuffer;
  names: string[];
}

export class GpuTimer {
  /** pass 名 → 毫秒。 */
  readonly milliseconds = new Map<string, number>();
  private readonly device: GPUDevice;
  private readonly querySet: GPUQuerySet | undefined;
  private readonly resolveBuffer: GPUBuffer | undefined;
  private readonly idle: Readback[] = [];
  private names: string[] = [];

  constructor(device: GPUDevice) {
    this.device = device;
    if (!device.features.has('timestamp-query')) return;
    this.querySet = device.createQuerySet({ type: 'timestamp', count: MAX_PASSES * 2 });
    this.resolveBuffer = device.createBuffer({
      size: MAX_PASSES * 16,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    for (let i = 0; i < 4; i++) this.idle.push({ buffer: this.createReadback(), names: [] });
  }

  /** 给下一个 pass 分配一对时间戳。 */
  next(name: string): GPURenderPassTimestampWrites | undefined {
    if (!this.querySet || this.names.length >= MAX_PASSES) return undefined;
    const index = this.names.push(name) - 1;
    return {
      querySet: this.querySet,
      beginningOfPassWriteIndex: index * 2,
      endOfPassWriteIndex: index * 2 + 1,
    };
  }

  /** 录完全部 pass 后调用；返回的函数在 submit 之后调用。 */
  resolve(encoder: GPUCommandEncoder): () => void {
    const names = this.names;
    this.names = [];
    const readback = this.idle.pop();
    if (!this.querySet || !this.resolveBuffer || !readback || names.length === 0) {
      if (readback) this.idle.push(readback);
      return () => undefined;
    }
    readback.names = names;
    encoder.resolveQuerySet(this.querySet, 0, names.length * 2, this.resolveBuffer, 0);
    encoder.copyBufferToBuffer(this.resolveBuffer, 0, readback.buffer, 0, names.length * 16);
    return () => void this.collect(readback);
  }

  private async collect(readback: Readback): Promise<void> {
    await readback.buffer.mapAsync(GPUMapMode.READ);
    const stamps = new BigInt64Array(readback.buffer.getMappedRange());
    const current = new Map<string, number>();
    readback.names.forEach((name, i) => {
      const elapsed = Math.max(0, Number(stamps[i * 2 + 1] - stamps[i * 2]) / 1e6);
      current.set(name, (current.get(name) ?? 0) + elapsed);
    });
    readback.buffer.unmap();
    this.idle.push(readback);

    for (const name of this.milliseconds.keys()) if (!current.has(name)) this.milliseconds.delete(name);
    for (const [name, elapsed] of current) {
      const previous = this.milliseconds.get(name) ?? elapsed;
      this.milliseconds.set(name, previous + (elapsed - previous) * SMOOTHING);
    }
  }

  private createReadback(): GPUBuffer {
    return this.device.createBuffer({
      size: MAX_PASSES * 16,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
  }
}
