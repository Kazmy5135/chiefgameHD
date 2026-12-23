import { mat4, vec3, vec4, type Mat4 } from 'wgpu-matrix';

/** 相机的全部参数。投影用反向深度：近平面 1，无穷远 0。 */
export interface CameraState {
  readonly position: ArrayLike<number>;
  /** 世界到观察空间；观察空间右手系，看向 -Z。 */
  readonly view: Mat4;
  readonly projection: Mat4;
  /** 只管离它这么远以内的，米；省略时一直看到天边。 */
  readonly reach?: number;
  /** 镜头跟着的人，挡在中间的东西透掉。 */
  readonly focus?: Focus;
}

export interface Focus {
  readonly position: readonly [number, number, number];
  /** 他四周多宽一圈要看得见，米。 */
  readonly radius: number;
}

/** 目标的像素尺寸。 */
export interface ViewSize {
  readonly width: number;
  readonly height: number;
}

/** 一个可以拿来画场景的视角。 */
export interface View extends CameraState {
  readonly viewProjection: Mat4;
  readonly frustum: Frustum;
  /** 装着这个视角 Frame uniform 的绑定组。 */
  readonly frameGroup: GPUBindGroup;
}

/** 包围球 [x, y, z, 半径]。 */
export type Sphere = ArrayLike<number>;

/** 五个或六个朝内的平面 [nx, ny, nz, d]；无穷远投影没有远平面，可以另给一个球限定范围。 */
export class Frustum {
  /** 一个平面四个数，挨着放。 */
  private readonly planes: Float32Array;
  private readonly within: Float32Array | undefined;

  constructor(viewProjection: Mat4, within?: Sphere) {
    this.within = within && Float32Array.from(within);
    const m = mat4.transpose(viewProjection);
    const row = (i: number): Float32Array => m.subarray(i * 4, i * 4 + 4) as Float32Array;
    const [x, y, z, w] = [row(0), row(1), row(2), row(3)];
    const candidates = [vec4.add(w, x), vec4.subtract(w, x), vec4.add(w, y), vec4.subtract(w, y), z];
    candidates.push(vec4.subtract(w, z));
    const planes = candidates.flatMap((plane) => {
      const length = vec3.length(plane);
      return length > 1e-6 ? [...vec4.scale(plane, 1 / length)] : [];
    });
    this.planes = new Float32Array(planes);
  }

  intersects(sphere: Sphere): boolean {
    return this.intersectsAt(Float32Array.from(sphere), 0);
  }

  /** 包围球挨着放在一个数组里，查从 start 起的那一个。一帧要查几万次，所以写成平铺的循环。 */
  intersectsAt(spheres: Float32Array, start: number): boolean {
    const x = spheres[start];
    const y = spheres[start + 1];
    const z = spheres[start + 2];
    const radius = spheres[start + 3];
    const { planes, within } = this;
    if (within) {
      const reach = within[3] + radius;
      if ((x - within[0]) ** 2 + (y - within[1]) ** 2 + (z - within[2]) ** 2 > reach * reach) return false;
    }
    for (let i = 0; i < planes.length; i += 4) {
      if (planes[i] * x + planes[i + 1] * y + planes[i + 2] * z + planes[i + 3] < -radius) return false;
    }
    return true;
  }
}

/** 包围球 bounds[start…] 有没有碰到镜头和人之间的那条道。 */
export function isInTheWay({ position, focus }: CameraState, bounds: Float32Array, start: number): boolean {
  if (!focus) return false;
  let [along, length] = [0, 0];
  for (let axis = 0; axis < 3; axis++) {
    const sight = focus.position[axis] - position[axis];
    along += (bounds[start + axis] - position[axis]) * sight;
    length += sight * sight;
  }
  const share = length > 0 ? Math.min(1, Math.max(0, along / length)) : 0;
  let gap = 0;
  for (let axis = 0; axis < 3; axis++) {
    const nearest = position[axis] + (focus.position[axis] - position[axis]) * share;
    gap += (bounds[start + axis] - nearest) ** 2;
  }
  return gap < (bounds[start + 3] + focus.radius) ** 2;
}

export function lookAt(position: ArrayLike<number>, target: ArrayLike<number>): Mat4 {
  return mat4.lookAt([...asTriple(position)], [...asTriple(target)], [0, 1, 0]);
}

/** 无穷远的反向深度透视投影。fovY 单位是弧度。 */
export function perspective(fovY: number, aspect: number, near: number): Mat4 {
  return mat4.perspectiveReverseZ(fovY, aspect, near);
}

function asTriple(value: ArrayLike<number>): [number, number, number] {
  return [value[0], value[1], value[2]];
}
