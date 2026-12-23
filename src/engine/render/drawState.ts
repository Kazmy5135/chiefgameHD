/** 记着一个 pass 里已经设了哪些绑定，一样的不再设：每条编码命令都要穿过浏览器进程，一帧几万条会拖垮主线程。 */
export class DrawState {
  private readonly encoder: GPURenderPassEncoder;
  private readonly groups: GPUBindGroup[] = [];
  private readonly vertices: GPUBuffer[] = [];
  private indices: GPUBuffer | undefined;

  constructor(encoder: GPURenderPassEncoder) {
    this.encoder = encoder;
  }

  setGroup(index: number, group: GPUBindGroup): void {
    if (this.groups[index] === group) return;
    this.groups[index] = group;
    this.encoder.setBindGroup(index, group);
  }

  setVertices(slot: number, buffer: GPUBuffer): void {
    if (this.vertices[slot] === buffer) return;
    this.vertices[slot] = buffer;
    this.encoder.setVertexBuffer(slot, buffer);
  }

  setIndices(buffer: GPUBuffer): void {
    if (this.indices === buffer) return;
    this.indices = buffer;
    this.encoder.setIndexBuffer(buffer, 'uint32');
  }
}
