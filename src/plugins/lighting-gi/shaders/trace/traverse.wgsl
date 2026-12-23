// 两级 BVH 的遍历：traceClosest 找最近的交点，traceAny 只问有没有挡住。
#include "plugins/lighting-gi/shaders/common/guard.wgsl"
#include "plugins/lighting-gi/shaders/trace/format.wgsl"

const TRACE_MISS = 0xffffffffu;
// 重心坐标放宽一点，光线不会从两个三角形的接缝里漏过去
const EDGE_TOLERANCE = 1e-5;

struct TraceRay {
  origin: vec3f,
  direction: vec3f,
  minDistance: f32,
  maxDistance: f32,
}

struct TraceHit {
  distance: f32,
  // TRACE_MISS 表示没打到
  triangle: u32,
  instance: u32,
  barycentric: vec2f,
}

fn traceClosest(ray: TraceRay) -> TraceHit {
  return traverse(ray, false);
}

fn traceAny(ray: TraceRay) -> bool {
  return traverse(ray, true).triangle != TRACE_MISS;
}

fn traverse(ray: TraceRay, stopAtFirst: bool) -> TraceHit {
  var hit = TraceHit(ray.maxDistance, TRACE_MISS, 0u, vec2f(0.0));
  var stack: array<u32, TRACE_STACK_SIZE>;
  var top = 0u;
  // 进到某个实例里时，栈退回到这个高度就说明这个实例走完了
  var instanceTop = 0u;
  var isInside = false;
  var instance = 0u;
  var origin = ray.origin;
  var direction = ray.direction;
  var inverse = safeInverse(direction);
  var current = 0u;

  loop {
    if ((current & TRACE_LEAF_BIT) == 0u) {
      let node = traceNodes[current];
      let left = enterBox(node.leftMin, node.leftMax, origin, inverse, ray.minDistance, hit.distance);
      let right = enterBox(node.rightMin, node.rightMax, origin, inverse, ray.minDistance, hit.distance);
      let isLeftFirst = left <= right;
      let nearest = min(left, right);
      if (nearest < TRACE_FAR) {
        current = select(node.right, node.left, isLeftFirst);
        if (max(left, right) < TRACE_FAR) {
          stack[top] = select(node.left, node.right, isLeftFirst);
          top++;
        }
        continue;
      }
    } else if (!isInside) {
      // 顶层的叶子是一个实例：换到它的局部空间继续走。方向不归一化，距离仍是世界空间的
      instance = leafFirst(current);
      let rows = traceInstances[instance].toObject;
      origin = vec4f(ray.origin, 1.0) * mat3x4f(rows[0], rows[1], rows[2]);
      direction = vec4f(ray.direction, 0.0) * mat3x4f(rows[0], rows[1], rows[2]);
      inverse = safeInverse(direction);
      isInside = true;
      instanceTop = top;
      current = traceInstances[instance].root;
      continue;
    } else {
      let first = leafFirst(current);
      for (var i = first; i < first + leafCount(current); i++) {
        if (intersectTriangle(i, origin, direction, ray.minDistance, &hit)) {
          hit.instance = instance;
          if (stopAtFirst) {
            return hit;
          }
        }
      }
    }

    if (isInside && top == instanceTop) {
      isInside = false;
      origin = ray.origin;
      direction = ray.direction;
      inverse = safeInverse(direction);
    }
    if (top == 0u) {
      break;
    }
    top--;
    current = stack[top];
  }
  return hit;
}

const TRACE_FAR = 1e29;

fn safeInverse(direction: vec3f) -> vec3f {
  let tiny = select(vec3f(-1e-18), vec3f(1e-18), direction >= vec3f(0.0));
  return 1.0 / select(direction, tiny, abs(direction) < vec3f(1e-18));
}

// 光线进入盒子的距离；碰不到返回 TRACE_FAR
fn enterBox(low: vec3f, high: vec3f, origin: vec3f, inverse: vec3f, minDistance: f32, maxDistance: f32) -> f32 {
  let a = (low - origin) * inverse;
  let b = (high - origin) * inverse;
  let near = min(a, b);
  let far = max(a, b);
  let enter = max(max(near.x, near.y), max(near.z, minDistance));
  let exit = min(min(far.x, far.y), min(far.z, maxDistance));
  return select(TRACE_FAR, enter, enter <= exit * 1.0000004);
}

// Möller–Trumbore，两面都算。更近才更新 hit
fn intersectTriangle(index: u32, origin: vec3f, direction: vec3f, minDistance: f32, hit: ptr<function, TraceHit>) -> bool {
  let triangle = traceTriangles[index];
  let edge1 = bitcast<vec3f>(triangle.edge1.xyz);
  let edge2 = bitcast<vec3f>(triangle.edge2.xyz);
  let p = cross(direction, edge2);
  let determinant = dot(edge1, p);
  if (determinant == 0.0) {
    return false;
  }
  let inverseDeterminant = 1.0 / determinant;
  let s = origin - bitcast<vec3f>(triangle.origin.xyz);
  let u = dot(s, p) * inverseDeterminant;
  let q = cross(s, edge1);
  let v = dot(direction, q) * inverseDeterminant;
  let t = dot(edge2, q) * inverseDeterminant;
  if (u < -EDGE_TOLERANCE || v < -EDGE_TOLERANCE || u + v > 1.0 + EDGE_TOLERANCE) {
    return false;
  }
  // 非数和谁比都不成立，会一路漏到最后算作打中
  if (!isFiniteNumber(t) || t < minDistance || t >= (*hit).distance) {
    return false;
  }
  (*hit).distance = t;
  (*hit).triangle = index;
  (*hit).barycentric = vec2f(u, v);
  return true;
}
