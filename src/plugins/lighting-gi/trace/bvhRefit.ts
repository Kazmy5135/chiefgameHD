import { growBox, halfArea, resetBox } from './boxes.ts';
import type { BoundsArray, Bvh } from './bvhBuilder.ts';
import { LEFT_CHILD, NODE_WORDS, RIGHT_CHILD, isLeaf, leafCount, leafFirst } from './format.ts';

/** 孩子编号在节点里的位置，和它的盒子从哪个字开始。 */
const SLOTS = [
  [LEFT_CHILD, 0],
  [RIGHT_CHILD, 8],
] as const;

/**
 * 图元动了以后只更新盒子，不改树的结构，比重建快得多。两边都不能有空孩子。
 * 返回全部盒子的面积之和：和刚建好时比，就知道树松了多少。
 */
export function refitBvh({ nodes, order }: Bvh, bounds: BoundsArray): number {
  const floats = new Float32Array(nodes.buffer, nodes.byteOffset, nodes.length);
  const boxes = new Float32Array((nodes.length / NODE_WORDS) * 6);
  const box = new Float32Array(6);
  let area = 0;
  // 孩子的下标总比父亲大，倒着走一遍，轮到父亲时孩子都已经算好
  for (let node = nodes.length / NODE_WORDS - 1; node >= 0; node--) {
    resetBox(boxes, node * 6);
    for (const [slot, at] of SLOTS) {
      const reference = nodes[node * NODE_WORDS + slot];
      resetBox(box, 0);
      if (isLeaf(reference)) {
        const first = leafFirst(reference);
        for (let i = first; i < first + leafCount(reference); i++) growBox(box, 0, bounds, order[i] * 6);
      } else {
        growBox(box, 0, boxes, reference * 6);
      }
      const to = node * NODE_WORDS + at;
      for (let axis = 0; axis < 3; axis++) {
        floats[to + axis] = box[axis];
        floats[to + axis + 4] = box[axis + 3];
      }
      growBox(boxes, node * 6, box, 0);
      area += halfArea(box);
    }
  }
  return area;
}
