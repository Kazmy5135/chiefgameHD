import { mat4n, vec3n } from 'wgpu-matrix';

export type Color = readonly [number, number, number];

const LIGHT = vec3n.normalize([0.45, 0.8, 0.55]);

/** 简图用的小光栅器：平面着色、深度缓冲，不需要显卡。 */
export class Rasterizer {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
  private readonly depth: Float32Array;
  private readonly viewProjection: number[];

  constructor(width: number, height: number, eye: readonly number[], target: readonly number[], fov = 0.6) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint8Array(width * height * 3).fill(232);
    this.depth = new Float32Array(width * height).fill(Infinity);
    const view = mat4n.lookAt([...eye], [...target], [0, 1, 0]);
    this.viewProjection = mat4n.multiply(mat4n.perspective(fov, width / height, 0.1, 200), view);
  }

  triangle(a: readonly number[], b: readonly number[], c: readonly number[], color: Color): void {
    const normal = vec3n.normalize(vec3n.cross(vec3n.sub([...b], [...a]), vec3n.sub([...c], [...a])));
    const shade = 0.35 + 0.65 * Math.abs(vec3n.dot(normal, LIGHT));
    this.fill(
      [a, b, c].map((point) => this.project(point)),
      color.map((value) => value * shade),
    );
  }

  line(a: readonly number[], b: readonly number[], color: Color, thickness = 1): void {
    const [from, to] = [this.project(a), this.project(b)];
    if (from[3] <= 0.1 || to[3] <= 0.1) return;
    const steps = Math.min(4000, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1])) + 1);
    for (let i = 0; i <= steps; i++) {
      const [x, y, z] = [0, 1, 2].map((axis) => from[axis] + ((to[axis] - from[axis]) * i) / steps);
      for (let dx = 0; dx < thickness; dx++) this.plot(Math.round(x) + dx, Math.round(y), z - 1e-4, color);
    }
  }

  circle(center: readonly number[], radius: number, color: Color): void {
    const point = (i: number): number[] => {
      const angle = (i / 32) * 2 * Math.PI;
      return [center[0] + Math.cos(angle) * radius, center[1], center[2] + Math.sin(angle) * radius];
    };
    for (let i = 0; i < 32; i++) this.line(point(i), point(i + 1), color, 2);
  }

  /** 屏幕坐标、深度、齐次 w。 */
  private project([x, y, z]: readonly number[]): number[] {
    const m = this.viewProjection;
    const [cx, cy, cz, cw] = [0, 1, 2, 3].map(
      (row) => m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row],
    );
    return [(cx / cw / 2 + 0.5) * this.width, (0.5 - cy / cw / 2) * this.height, cz / cw, cw];
  }

  private fill([a, b, c]: number[][], color: readonly number[]): void {
    if (Math.min(a[3], b[3], c[3]) <= 0.1) return;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 1e-9) return;
    const range = (axis: 0 | 1, limit: number): [number, number] => [
      Math.max(0, Math.floor(Math.min(a[axis], b[axis], c[axis]))),
      Math.min(limit - 1, Math.ceil(Math.max(a[axis], b[axis], c[axis]))),
    ];
    const [x0, x1] = range(0, this.width);
    const [y0, y1] = range(1, this.height);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const u = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / area;
        const v = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / area;
        const w = 1 - u - v;
        if (u >= 0 && v >= 0 && w >= 0) this.plot(x, y, u * a[2] + v * b[2] + w * c[2], color);
      }
    }
  }

  private plot(x: number, y: number, z: number, color: readonly number[]): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const index = y * this.width + x;
    if (z > this.depth[index]) return;
    this.depth[index] = z;
    this.pixels.set(color, index * 3);
  }
}
