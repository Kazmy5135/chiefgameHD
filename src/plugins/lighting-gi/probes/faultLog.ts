/** 打中的是哪个模型的哪一块。 */
export type DescribeHit = (root: number, triangle: number) => string;

/** 一次最多记几条，够认出是谁就行。 */
const CAPACITY = 4;
/** 与 shaders/probes/blend.wgsl 的 FaultLog 一致：前 16 字节是条数，后面每条 32 字节。 */
const HEADER_BYTES = 16;
const ENTRY_BYTES = 32;
const LOG_BYTES = HEADER_BYTES + CAPACITY * ENTRY_BYTES;
/** 隔这么久读回一次，秒。 */
const INTERVAL = 1;
/** 与 shaders/probes/faults.wgsl 一致。 */
const CAUSES: Readonly<Record<number, string>> = {
  [-1]: '法线算成了非数',
  [-2]: '查到的探针是非数',
  [-3]: '灯或自发光算成了非数',
};

/** 探针的光线算坏时，显卡把打中了谁记在 buffer 里；这里每秒读回来写进日志，好顺着找到源头。 */
export class FaultLog {
  readonly buffer: GPUBuffer;
  private readonly device: GPUDevice;
  private readonly describeHit: DescribeHit;
  private readonly readback: GPUBuffer;
  private isReading = false;
  private lastRead = 0;

  constructor(device: GPUDevice, describeHit: DescribeHit) {
    this.device = device;
    this.describeHit = describeHit;
    const { STORAGE, COPY_SRC, COPY_DST, MAP_READ } = GPUBufferUsage;
    this.buffer = device.createBuffer({
      label: 'gi.faultLog',
      size: LOG_BYTES,
      usage: STORAGE | COPY_SRC | COPY_DST,
    });
    this.readback = device.createBuffer({
      label: 'gi.faultReadback',
      size: LOG_BYTES,
      usage: MAP_READ | COPY_DST,
    });
  }

  /** 每帧调用，到时间才真的读。 */
  collect(time: number): void {
    // 跳回更早的时刻也算到时间了
    if (this.isReading || Math.abs(time - this.lastRead) < INTERVAL) return;
    this.lastRead = time;
    this.isReading = true;
    const encoder = this.device.createCommandEncoder();
    encoder.copyBufferToBuffer(this.buffer, 0, this.readback, 0, LOG_BYTES);
    encoder.clearBuffer(this.buffer);
    this.device.queue.submit([encoder.finish()]);
    void this.report(time).finally(() => (this.isReading = false));
  }

  private async report(time: number): Promise<void> {
    await this.readback.mapAsync(GPUMapMode.READ);
    const lines = describeFaults(this.readback.getMappedRange().slice(0), this.describeHit);
    this.readback.unmap();
    if (lines.length > 0) console.warn(`[lighting-gi] ${time.toFixed(1)} 秒，${lines.join('\n  ')}`);
  }
}

/** 没有坏的返回空数组；否则第一行是总数，后面一行一条。 */
export function describeFaults(log: ArrayBuffer, describeHit: DescribeHit): string[] {
  const [count] = new Uint32Array(log, 0, 1);
  if (count === 0) return [];
  const capacity = Math.floor((log.byteLength - HEADER_BYTES) / ENTRY_BYTES);
  const lines = Array.from({ length: Math.min(count, capacity) }, (_, i) => {
    const [x, y, z, distance, mark, triangle, cause] = new Float32Array(
      log,
      HEADER_BYTES + i * ENTRY_BYTES,
      7,
    );
    const at = [x, y, z].map((value) => value.toFixed(2)).join(', ');
    const what = CAUSES[cause] ?? `亮到 ${cause.toFixed(0)} 尼特`;
    return `${what}：打中 ${describeHit(-1 - mark, triangle)}，三角形 ${triangle}，在 (${at})，离探针 ${distance.toFixed(2)} 米`;
  });
  return [`探针有 ${count} 条光线算坏了，已丢掉`, ...lines];
}
