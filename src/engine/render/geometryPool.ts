export const POSITION_STRIDE = 12;
export const ATTRIBUTE_STRIDE = 32;
const INDEX_STRIDE = 4;

/** 一块能放多少个顶点、多少个下标。比这还大的网格自己占一块。 */
const BLOCK_VERTICES = 1 << 20;
const BLOCK_INDICES = 1 << 22;

/** 一个网格要上传的数据。 */
export interface GeometryData {
  readonly positions: Float32Array<ArrayBuffer>;
  readonly attributes: Uint8Array<ArrayBuffer>;
  readonly indices: Uint32Array<ArrayBuffer>;
}

export interface GeometryBuffers {
  readonly positions: GPUBuffer;
  readonly attributes: GPUBuffer;
  readonly indices: GPUBuffer;
}

/** 网格放在哪几个缓冲里、从第几个顶点和下标开始。 */
export interface GeometryPlace {
  readonly buffers: GeometryBuffers;
  readonly baseVertex: number;
  readonly firstIndex: number;
}

interface Block {
  readonly buffers: GeometryBuffers;
  readonly vertexCapacity: number;
  readonly indexCapacity: number;
  usedVertices: number;
  usedIndices: number;
}

/**
 * 网格拼在几块大缓冲里，画的时候只换起点，不用每个网格重设一遍缓冲。
 * 只往后加，不单独收回：一块里的网格都没人用了，整块随它们一起回收。
 */
export class GeometryPool {
  private readonly device: GPUDevice;
  private block: Block | undefined;

  constructor(device: GPUDevice) {
    this.device = device;
  }

  add(data: GeometryData): GeometryPlace {
    const [vertices, indices] = [data.positions.length / 3, data.indices.length];
    if (!this.block || !hasRoom(this.block, vertices, indices)) {
      this.block = this.createBlock(Math.max(BLOCK_VERTICES, vertices), Math.max(BLOCK_INDICES, indices));
    }
    const { block } = this;
    const place = {
      buffers: block.buffers,
      baseVertex: block.usedVertices,
      firstIndex: block.usedIndices,
    };
    this.write(data, place);
    block.usedVertices += vertices;
    block.usedIndices += indices;
    return place;
  }

  /** 单独占一组缓冲：蒙皮要把整个缓冲绑给计算着色器。 */
  addAlone(data: GeometryData): GeometryPlace {
    const { buffers } = this.createBlock(data.positions.length / 3, data.indices.length);
    const place = { buffers, baseVertex: 0, firstIndex: 0 };
    this.write(data, place);
    return place;
  }

  private write(data: GeometryData, { buffers, baseVertex, firstIndex }: GeometryPlace): void {
    const { queue } = this.device;
    queue.writeBuffer(buffers.positions, baseVertex * POSITION_STRIDE, data.positions);
    queue.writeBuffer(buffers.attributes, baseVertex * ATTRIBUTE_STRIDE, data.attributes);
    queue.writeBuffer(buffers.indices, firstIndex * INDEX_STRIDE, data.indices);
  }

  private createBlock(vertexCapacity: number, indexCapacity: number): Block {
    const vertex = GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE;
    const buffers = {
      positions: this.createBuffer(vertexCapacity * POSITION_STRIDE, vertex),
      attributes: this.createBuffer(vertexCapacity * ATTRIBUTE_STRIDE, vertex),
      indices: this.createBuffer(indexCapacity * INDEX_STRIDE, GPUBufferUsage.INDEX),
    };
    return { buffers, vertexCapacity, indexCapacity, usedVertices: 0, usedIndices: 0 };
  }

  private createBuffer(size: number, usage: GPUBufferUsageFlags): GPUBuffer {
    return this.device.createBuffer({ label: 'geometry', size, usage: usage | GPUBufferUsage.COPY_DST });
  }
}

function hasRoom(block: Block, vertices: number, indices: number): boolean {
  return (
    block.usedVertices + vertices <= block.vertexCapacity &&
    block.usedIndices + indices <= block.indexCapacity
  );
}
