import { type Vec3, vec3 } from '../math/vector.ts';

/** 路上每隔这么远记一个点，米。 */
const SPACING = 0.04;
/** 看多少个点来定路的走向：头几乎停住、只左右晃的时候，最近两个点说明不了往哪走。 */
const HEADING_SPAN = 5;
/** 摆一节最多试几次，差多少米以内算准。 */
const CHORD_ROUNDS = 8;
const CHORD_TOLERANCE = 5e-4;

/** 走过的路。头在最前面，后面的身体按离头多远在路上取点。 */
export class Trail {
  /** 从头往后。第一个点一直是头此刻的位置。 */
  private points: Vec3[] = [];
  private length = 1;

  /** 身后是一条直路。 */
  reset(head: Readonly<Vec3>, back: Readonly<Vec3>, length: number): void {
    this.length = length;
    const count = Math.ceil(length / SPACING) + 1;
    this.points = Array.from({ length: count }, (_, i) =>
      vec3.addScaled(head as Vec3, back as Vec3, i * SPACING),
    );
  }

  push(head: Readonly<Vec3>): void {
    this.retreat(head);
    vec3.copy(head as Vec3, this.points[0]);
    const step = vec3.sub(this.points[0], this.points[1]);
    const count = Math.floor(vec3.length(step) / SPACING);
    if (count < 1) return;
    const passed = Array.from({ length: count }, (_, i) =>
      vec3.addScaled(this.points[1], step, (count - i) / (count + 1)),
    );
    this.points.splice(1, 0, ...passed);
    const kept = Math.ceil(this.length / SPACING) + 2;
    if (this.points.length > kept) this.points.length = kept;
  }

  /** 头往后缩：已经退回去的那段路不算数了，身子顺着原路往后让，尾巴照着原来的方向接着退，不会对折。 */
  private retreat(head: Readonly<Vec3>): void {
    const { points } = this;
    for (let round = 0; round < points.length; round++) {
      const behind = vec3.sub(points[1], points[1 + HEADING_SPAN]);
      if (vec3.dot(vec3.sub(head as Vec3, points[1]), behind) >= 0) return;
      points.splice(1, 1);
      points.push(extend(points.at(-1)!, points.at(-5)!, SPACING));
    }
  }

  /** 离头 distance 米处；负数是沿着头的方向往前延长，超过尽头就沿尾巴的方向延长。 */
  sample(distance: number): Vec3 {
    const { points } = this;
    if (distance < 0) return extend(points[0], points[Math.min(4, points.length - 1)], -distance);
    let left = distance;
    for (let i = 0; i + 1 < points.length; i++) {
      const span = vec3.distance(points[i], points[i + 1]);
      if (left <= span && span > 0) return vec3.lerp(points[i], points[i + 1], left / span);
      left -= span;
    }
    return extend(points.at(-1)!, points.at(-5)!, left);
  }

  /**
   * 从离头 start 米处开始，一节节往后摆：每节是直的，量的是两头的直线距离，不是路程，
   * 所以拐弯时节点仍然正好落在路上。返回各节点和最后一个节点离头多远。
   */
  follow(start: number, lengths: readonly number[]): { points: Vec3[]; end: number } {
    return walkChords((distance) => this.sample(distance), start, lengths);
  }

  copy(): Trail {
    const copied = new Trail();
    copied.length = this.length;
    copied.points = this.points.map((point) => [...point]);
    return copied;
  }

  /** 换一条路：sample 给出离头多远处在哪。 */
  relay(sample: (distance: number) => Vec3): void {
    this.points = this.points.map((_, i) => sample(i * SPACING));
  }

  /** 掉头：离头 length 米处成了新的头。 */
  reverse(length: number): void {
    const count = Math.ceil(length / SPACING);
    const along = Array.from({ length: count + 1 }, (_, i) => this.sample(length * (1 - i / count)));
    const tail = extend(along.at(-1)!, along.at(-5)!, this.length - length + SPACING * 2);
    this.points = along;
    this.points.push(tail);
  }
}

/** 沿一条路一节节往后摆，每节量直线距离；sample 给出离头多远处在哪。 */
export function walkChords(
  sample: (distance: number) => Vec3,
  start: number,
  lengths: readonly number[],
): { points: Vec3[]; end: number } {
  let end = start;
  const points = [sample(end)];
  for (const length of lengths) {
    const from = points.at(-1)!;
    end += length;
    let point = sample(end);
    for (let round = 0; round < CHORD_ROUNDS; round++) {
      const short = length - vec3.distance(from, point);
      if (short < CHORD_TOLERANCE) break;
      end += short;
      point = sample(end);
    }
    points.push(point);
  }
  return { points, end };
}

/** 从 from 点起，沿 behind → from 的方向再走 distance。 */
function extend(from: Vec3, behind: Vec3, distance: number): Vec3 {
  return vec3.addScaled(from, vec3.normalize(vec3.sub(from, behind)), distance);
}
