/** 包围盒：min.xyz max.xyz。 */
type MutableBox = Float32Array | Float64Array;

export function resetBox(box: MutableBox, at: number): void {
  for (let axis = 0; axis < 3; axis++) {
    box[at + axis] = Infinity;
    box[at + axis + 3] = -Infinity;
  }
}

/** 撑大 box[at…]，把 other[from…] 也包进来。 */
export function growBox(box: MutableBox, at: number, other: ArrayLike<number>, from: number): void {
  for (let axis = 0; axis < 3; axis++) {
    if (other[from + axis] < box[at + axis]) box[at + axis] = other[from + axis];
    if (other[from + axis + 3] > box[at + axis + 3]) box[at + axis + 3] = other[from + axis + 3];
  }
}

export function halfArea(box: ArrayLike<number>): number {
  const [x, y, z] = [box[3] - box[0], box[4] - box[1], box[5] - box[2]];
  return x < 0 ? 0 : x * y + y * z + z * x;
}
