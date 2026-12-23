import {
  INSTANCE_WORDS,
  LEFT_CHILD,
  NODE_WORDS,
  RIGHT_CHILD,
  STACK_SIZE,
  TRIANGLE_WORDS,
  isLeaf,
  leafCount,
  leafFirst,
} from '../../../src/plugins/lighting-gi/trace/format.ts';
import type { TraceScene } from '../../../src/plugins/lighting-gi/trace/traceScene.ts';

export type Vector = readonly [number, number, number];

export interface CpuHit {
  readonly distance: number;
  readonly triangle: number;
  readonly instance: number;
}

interface Best {
  distance: number;
  triangle: number;
  instance: number;
}

const EDGE_TOLERANCE = 1e-5;
const FAR = 1e29;

/** shaders/trace/traverse.wgsl 的对照实现，读的是同一份显存格式。 */
export class CpuTracer {
  /** 遍历中用到过的最大栈深。 */
  deepestStack = 0;
  /** 累计访问的节点数，用来看树的质量。 */
  visitedNodes = 0;
  private readonly nodes: { words: Uint32Array; floats: Float32Array };
  private readonly triangles: Float32Array;
  private readonly instances: { words: Uint32Array; floats: Float32Array };

  constructor(scene: TraceScene) {
    const view = (words: Uint32Array): { words: Uint32Array; floats: Float32Array } => ({
      words,
      floats: new Float32Array(words.buffer, words.byteOffset, words.length),
    });
    this.nodes = view(scene.nodes.words);
    this.triangles = view(scene.triangles.words).floats;
    this.instances = view(scene.instances.words);
  }

  closest(origin: Vector, direction: Vector, min = 0, max = 1e4): CpuHit | undefined {
    const best: Best = { distance: max, triangle: -1, instance: -1 };
    const stack = [0];
    while (stack.length > 0) {
      const reference = stack.pop()!;
      if (isLeaf(reference)) this.enterInstance(leafFirst(reference), origin, direction, min, best);
      else this.pushChildren(reference, origin, direction, min, best.distance, stack, 0);
    }
    return best.triangle < 0 ? undefined : best;
  }

  private enterInstance(instance: number, origin: Vector, direction: Vector, min: number, best: Best): void {
    const { floats, words } = this.instances;
    const at = instance * INSTANCE_WORDS;
    const transform = (v: Vector, w: number): Vector => {
      const row = (r: number): number =>
        floats[at + r] * v[0] +
        floats[at + r + 1] * v[1] +
        floats[at + r + 2] * v[2] +
        floats[at + r + 3] * w;
      return [row(0), row(4), row(8)];
    };
    const localOrigin = transform(origin, 1);
    const localDirection = transform(direction, 0);
    const stack = [words[at + 12]];
    while (stack.length > 0) {
      const reference = stack.pop()!;
      if (!isLeaf(reference)) {
        this.pushChildren(reference, localOrigin, localDirection, min, best.distance, stack, 16);
        continue;
      }
      const first = leafFirst(reference);
      for (let triangle = first; triangle < first + leafCount(reference); triangle++) {
        const t = this.intersect(triangle, localOrigin, localDirection);
        if (t !== undefined && t >= min && t < best.distance)
          Object.assign(best, { distance: t, triangle, instance });
      }
    }
  }

  private pushChildren(
    node: number,
    origin: Vector,
    direction: Vector,
    min: number,
    max: number,
    stack: number[],
    reserved: number,
  ): void {
    this.visitedNodes++;
    const at = node * NODE_WORDS;
    const left = this.enterBox(at, origin, direction, min, max);
    const right = this.enterBox(at + 8, origin, direction, min, max);
    const children: [number, number][] = [
      [left, this.nodes.words[at + LEFT_CHILD]],
      [right, this.nodes.words[at + RIGHT_CHILD]],
    ];
    children.sort((a, b) => b[0] - a[0]);
    for (const [enter, reference] of children) if (enter < FAR) stack.push(reference);
    this.deepestStack = Math.max(this.deepestStack, stack.length + reserved);
    if (stack.length + reserved > STACK_SIZE) throw new Error('遍历栈溢出');
  }

  private enterBox(at: number, origin: Vector, direction: Vector, min: number, max: number): number {
    const { floats } = this.nodes;
    let [enter, exit] = [min, max];
    for (let axis = 0; axis < 3; axis++) {
      const d = Math.abs(direction[axis]) < 1e-18 ? (direction[axis] < 0 ? -1e-18 : 1e-18) : direction[axis];
      const a = (floats[at + axis] - origin[axis]) / d;
      const b = (floats[at + 4 + axis] - origin[axis]) / d;
      enter = Math.max(enter, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
    }
    return enter <= exit * 1.0000004 ? enter : FAR;
  }

  private intersect(triangle: number, origin: Vector, direction: Vector): number | undefined {
    const at = triangle * TRIANGLE_WORDS;
    const read = (offset: number): Vector => [
      this.triangles[at + offset],
      this.triangles[at + offset + 1],
      this.triangles[at + offset + 2],
    ];
    return intersectTriangle(read(0), read(4), read(8), origin, direction);
  }
}

/** 返回距离；没打到返回 undefined。 */
export function intersectTriangle(
  corner: Vector,
  edge1: Vector,
  edge2: Vector,
  origin: Vector,
  direction: Vector,
): number | undefined {
  const p = cross(direction, edge2);
  const determinant = dot(edge1, p);
  if (determinant === 0) return undefined;
  const s = subtract(origin, corner);
  const u = dot(s, p) / determinant;
  const q = cross(s, edge1);
  const v = dot(direction, q) / determinant;
  if (u < -EDGE_TOLERANCE || v < -EDGE_TOLERANCE || u + v > 1 + EDGE_TOLERANCE) return undefined;
  return dot(edge2, q) / determinant;
}

export function subtract(a: Vector, b: Vector): Vector {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function dot(a: Vector, b: Vector): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vector, b: Vector): Vector {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function normalize(v: Vector): Vector {
  const scale = 1 / Math.sqrt(dot(v, v));
  return [v[0] * scale, v[1] * scale, v[2] * scale];
}
