import { LEAF_CAPACITY, LEFT_CHILD, NODE_WORDS, RIGHT_CHILD, UNREACHABLE, leafReference } from './format.ts';

/** 包围盒数组：每个图元 6 个数，min.xyz max.xyz。 */
export type BoundsArray = Float32Array;

export interface BvhOptions {
  /** 一片叶子最多几个图元。 */
  readonly leafSize: number;
  readonly maxDepth: number;
}

export interface Bvh {
  /** 节点数据，格式见 format.ts；0 号是根。 */
  readonly nodes: Uint32Array<ArrayBuffer>;
  /** 图元的新顺序：叶子里的第 i 个图元是原来的 order[i]。 */
  readonly order: Uint32Array;
}

const BIN_COUNT = 16;

interface Split {
  readonly axis: number;
  readonly bin: number;
  readonly cost: number;
}

/** 分箱的表面积启发式（SAH）构建。用于底层的三角形和顶层的实例。 */
export function buildBvh(bounds: BoundsArray, options: BvhOptions): Bvh {
  const count = bounds.length / 6;
  if (count === 0) throw new Error('不能为空的图元集合建 BVH');
  if (options.leafSize > LEAF_CAPACITY) throw new Error(`leafSize 不能超过 ${LEAF_CAPACITY}`);
  return new Builder(bounds, count, options).build();
}

class Builder {
  private readonly bounds: BoundsArray;
  private readonly options: BvhOptions;
  private readonly order: Uint32Array;
  private readonly floats: Float32Array<ArrayBuffer>;
  private readonly words: Uint32Array<ArrayBuffer>;
  private readonly binCounts = new Uint32Array(BIN_COUNT);
  private readonly binBounds = new Float32Array(BIN_COUNT * 6);
  private readonly rightAreas = new Float64Array(BIN_COUNT);
  private nodeCount = 0;

  constructor(bounds: BoundsArray, count: number, options: BvhOptions) {
    this.bounds = bounds;
    this.options = options;
    this.order = Uint32Array.from({ length: count }, (_, index) => index);
    this.floats = new Float32Array(Math.max(1, count - 1) * NODE_WORDS);
    this.words = new Uint32Array(this.floats.buffer);
  }

  build(): Bvh {
    const count = this.order.length;
    if (count <= this.options.leafSize) {
      this.nodeCount = 1;
      this.writeChild(0, LEFT_CHILD, this.measure(0, count), leafReference(0, count));
      this.writeChild(0, RIGHT_CHILD, new Float64Array(6).fill(UNREACHABLE), leafReference(0, 1));
    } else {
      this.buildNode(0, count, 0);
    }
    return { nodes: this.words.slice(0, this.nodeCount * NODE_WORDS), order: this.order };
  }

  /** 为 [start, end) 建一个内部节点，返回它的下标。 */
  private buildNode(start: number, end: number, depth: number): number {
    const node = this.nodeCount++;
    const middle = this.partition(start, end, depth);
    this.buildChild(node, LEFT_CHILD, start, middle, depth + 1);
    this.buildChild(node, RIGHT_CHILD, middle, end, depth + 1);
    return node;
  }

  private buildChild(node: number, slot: number, start: number, end: number, depth: number): void {
    const count = end - start;
    const reference =
      count <= this.options.leafSize ? leafReference(start, count) : this.buildNode(start, end, depth);
    this.writeChild(node, slot, this.measure(start, end), reference);
  }

  private writeChild(node: number, slot: number, box: Float64Array, reference: number): void {
    // 左孩子占前 8 个字的坐标位，右孩子占后 8 个；两个编号都在前半
    const at = node * NODE_WORDS + (slot === LEFT_CHILD ? 0 : 8);
    this.floats.set(box.subarray(0, 3), at);
    this.floats.set(box.subarray(3, 6), at + 4);
    this.words[node * NODE_WORDS + slot] = reference;
  }

  private partition(start: number, end: number, depth: number): number {
    const centers = this.measureCenters(start, end);
    // 剩下的层数只够对半分时就不再挑，保证深度有上限
    const neededDepth = Math.ceil(Math.log2((end - start) / this.options.leafSize));
    if (depth + neededDepth < this.options.maxDepth) {
      const split = this.findSplit(start, end, centers);
      if (split) return this.partitionByBin(start, end, centers, split);
    }
    return this.partitionByMedian(start, end, centers);
  }

  private findSplit(start: number, end: number, centers: Float64Array): Split | undefined {
    let best: Split | undefined;
    for (let axis = 0; axis < 3; axis++) {
      if (centers[axis + 3] - centers[axis] <= 1e-7) continue;
      this.fillBins(start, end, axis, centers);
      const candidate = this.cheapestPlane(axis);
      if (candidate && (!best || candidate.cost < best.cost)) best = candidate;
    }
    return best;
  }

  private fillBins(start: number, end: number, axis: number, centers: Float64Array): void {
    const { bounds, binBounds, binCounts, order } = this;
    binCounts.fill(0);
    for (let bin = 0; bin < BIN_COUNT; bin++) resetBox(binBounds, bin * 6);
    for (let i = start; i < end; i++) {
      const bin = this.binOf(order[i], axis, centers);
      binCounts[bin]++;
      growBox(binBounds, bin * 6, bounds, order[i] * 6);
    }
  }

  /** 从右往左累计面积，再从左往右扫一遍，找最便宜的切面。 */
  private cheapestPlane(axis: number): Split | undefined {
    const { binBounds, binCounts, rightAreas } = this;
    const box = new Float32Array(6);
    resetBox(box, 0);
    for (let bin = BIN_COUNT - 1; bin > 0; bin--) {
      growBox(box, 0, binBounds, bin * 6);
      rightAreas[bin] = halfArea(box);
    }
    resetBox(box, 0);
    let left = 0;
    let total = 0;
    for (const count of binCounts) total += count;
    let best: Split | undefined;
    for (let bin = 1; bin < BIN_COUNT; bin++) {
      growBox(box, 0, binBounds, (bin - 1) * 6);
      left += binCounts[bin - 1];
      if (left === 0 || left === total) continue;
      const cost = left * halfArea(box) + (total - left) * rightAreas[bin];
      if (!best || cost < best.cost) best = { axis, bin, cost };
    }
    return best;
  }

  private binOf(primitive: number, axis: number, centers: Float64Array): number {
    const low = centers[axis];
    const scale = BIN_COUNT / (centers[axis + 3] - low);
    return Math.min(BIN_COUNT - 1, Math.floor((this.center(primitive, axis) - low) * scale));
  }

  private partitionByBin(start: number, end: number, centers: Float64Array, split: Split): number {
    const { order } = this;
    let middle = start;
    for (let i = start; i < end; i++) {
      if (this.binOf(order[i], split.axis, centers) >= split.bin) continue;
      [order[i], order[middle]] = [order[middle], order[i]];
      middle++;
    }
    return middle;
  }

  private partitionByMedian(start: number, end: number, centers: Float64Array): number {
    const extents = [0, 1, 2].map((axis) => centers[axis + 3] - centers[axis]);
    const axis = extents.indexOf(Math.max(...extents));
    this.order.subarray(start, end).sort((a, b) => this.center(a, axis) - this.center(b, axis) || a - b);
    return (start + end) >> 1;
  }

  private center(primitive: number, axis: number): number {
    return (this.bounds[primitive * 6 + axis] + this.bounds[primitive * 6 + axis + 3]) * 0.5;
  }

  private measure(start: number, end: number): Float64Array {
    const box = new Float64Array(6);
    resetBox(box, 0);
    for (let i = start; i < end; i++) growBox(box, 0, this.bounds, this.order[i] * 6);
    return box;
  }

  private measureCenters(start: number, end: number): Float64Array {
    const box = new Float64Array(6);
    resetBox(box, 0);
    for (let i = start; i < end; i++) {
      for (let axis = 0; axis < 3; axis++) {
        const center = this.center(this.order[i], axis);
        box[axis] = Math.min(box[axis], center);
        box[axis + 3] = Math.max(box[axis + 3], center);
      }
    }
    return box;
  }
}

type MutableBox = Float32Array | Float64Array;

function resetBox(box: MutableBox, at: number): void {
  box.fill(Infinity, at, at + 3);
  box.fill(-Infinity, at + 3, at + 6);
}

function growBox(box: MutableBox, at: number, other: ArrayLike<number>, from: number): void {
  for (let axis = 0; axis < 3; axis++) {
    if (other[from + axis] < box[at + axis]) box[at + axis] = other[from + axis];
    if (other[from + axis + 3] > box[at + axis + 3]) box[at + axis + 3] = other[from + axis + 3];
  }
}

function halfArea(box: ArrayLike<number>): number {
  const [x, y, z] = [box[3] - box[0], box[4] - box[1], box[5] - box[2]];
  return x < 0 ? 0 : x * y + y * z + z * x;
}
