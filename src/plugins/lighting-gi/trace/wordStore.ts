const INITIAL_WORDS = 1 << 12;

/** 显存缓冲在内存里的镜像：按 32 位字写入，记住改过的范围，由 GpuMirror 上传。 */
export class WordStore {
  words = new Uint32Array(INITIAL_WORDS);
  /** 已用的字数。 */
  length = 0;
  /** 还没上传的范围 [from, to)。 */
  dirty = { from: Infinity, to: 0 };

  /** 接在末尾，返回起始位置（字）。 */
  append(values: Uint32Array): number {
    const at = this.length;
    this.write(at, values);
    return at;
  }

  write(at: number, values: Uint32Array): void {
    const end = at + values.length;
    if (end > this.words.length) this.grow(end);
    this.words.set(values, at);
    this.length = Math.max(this.length, end);
    this.dirty = { from: Math.min(this.dirty.from, at), to: Math.max(this.dirty.to, end) };
  }

  private grow(needed: number): void {
    const words = new Uint32Array(Math.max(needed, this.words.length * 2));
    words.set(this.words);
    this.words = words;
  }
}

/** 一个 WordStore 对应的显存缓冲。镜像变长时重建缓冲，并整份重传。 */
export class GpuMirror {
  private readonly device: GPUDevice;
  private readonly store: WordStore;
  private readonly label: string;
  private gpu: GPUBuffer | undefined;

  constructor(device: GPUDevice, store: WordStore, label: string) {
    this.device = device;
    this.store = store;
    this.label = label;
  }

  /** 上传改动，返回当前的缓冲。每帧提交前调用一次。 */
  sync(): GPUBuffer {
    const { words, dirty } = this.store;
    if (this.gpu?.size !== words.byteLength) {
      this.gpu?.destroy();
      const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
      this.gpu = this.device.createBuffer({ label: this.label, size: words.byteLength, usage });
      this.device.queue.writeBuffer(this.gpu, 0, words);
    } else if (dirty.from < dirty.to) {
      this.device.queue.writeBuffer(this.gpu, dirty.from * 4, words, dirty.from, dirty.to - dirty.from);
    }
    this.store.dirty = { from: Infinity, to: 0 };
    return this.gpu;
  }

  destroy(): void {
    this.gpu?.destroy();
  }
}
