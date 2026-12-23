import type { MeshPrimitive } from '#engine';
import { type Vec3, vec3 } from '../math/vector.ts';

/** 攒平面着色的三角形，每个三角形独立顶点。 */
export class MeshBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly tangents: number[] = [];
  private readonly uvs: number[] = [];

  /**
   * 把几圈点依次连成侧面，再封上底和顶。每圈点数相同，
   * 顺着圈的前进方向看过去是逆时针（右手绕前进方向）。
   */
  addLoft(rings: readonly (readonly Vec3[])[]): void {
    for (let i = 0; i + 1 < rings.length; i++) {
      const [lower, upper] = [rings[i], rings[i + 1]];
      lower.forEach((a, j) => {
        const b = lower[(j + 1) % lower.length];
        const c = upper[(j + 1) % upper.length];
        const d = upper[j];
        this.addTriangle(a, b, c);
        this.addTriangle(a, c, d);
      });
    }
    this.addCap([...rings[0]].reverse());
    this.addCap(rings.at(-1)!);
  }

  build(material: string): MeshPrimitive {
    return {
      positions: Float32Array.from(this.positions),
      normals: Float32Array.from(this.normals),
      tangents: Float32Array.from(this.tangents),
      uvs: Float32Array.from(this.uvs),
      indices: Uint32Array.from({ length: this.positions.length / 3 }, (_, i) => i),
      material,
    };
  }

  private addCap(ring: readonly Vec3[]): void {
    for (let i = 1; i + 1 < ring.length; i++) this.addTriangle(ring[0], ring[i], ring[i + 1]);
  }

  private addTriangle(a: Vec3, b: Vec3, c: Vec3): void {
    const edge = vec3.sub(b, a);
    const normal = vec3.normalize(vec3.cross(edge, vec3.sub(c, a)));
    const tangent = vec3.normalize(edge);
    const bitangent = vec3.cross(normal, tangent);
    for (const point of [a, b, c]) {
      this.positions.push(...point);
      this.normals.push(...normal);
      this.tangents.push(...tangent, 1);
      this.uvs.push(vec3.dot(point, tangent), vec3.dot(point, bitangent));
    }
  }
}
