import { createHash } from 'node:crypto';
import { Document, NodeIO, type Material } from '@gltf-transform/core';
import { EXTMeshoptCompression } from '@gltf-transform/extensions';
import { MeshoptEncoder } from 'meshoptimizer';
import * as THREE from 'three';

interface Surface {
  readonly material: THREE.MeshStandardMaterial;
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly indices: number[];
}

/** 合并后的网格，每种材质一段，坐标相对 origin。 */
export type MergedMesh = readonly Surface[];

/** 合并一组物件里的网格；skip 返回真的子树不要。 */
export function mergeMeshes(
  objects: readonly THREE.Object3D[],
  origin: THREE.Matrix4,
  skip: (object: THREE.Object3D) => boolean,
): MergedMesh {
  const surfaces = new Map<string, Surface>();
  const toOrigin = origin.clone().invert();
  let count = 0;
  const visit = (object: THREE.Object3D): void => {
    if (skip(object)) return;
    if (object instanceof THREE.Mesh) {
      const material = object.material as THREE.MeshStandardMaterial;
      const surface = surfaces.get(material.uuid) ?? emptySurface(material);
      surfaces.set(material.uuid, surface);
      append(surface, object.geometry as THREE.BufferGeometry, toOrigin.clone().multiply(object.matrixWorld));
      // 每块板的木纹错开
      offsetLastUvs(surface, object.geometry as THREE.BufferGeometry, count++ * 1.37);
    }
    object.children.forEach(visit);
  };
  objects.forEach(visit);
  return [...surfaces.values()];
}

function emptySurface(material: THREE.MeshStandardMaterial): Surface {
  return { material, positions: [], normals: [], uvs: [], indices: [] };
}

function append(surface: Surface, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): void {
  const { position, normal } = geometry.attributes;
  const base = surface.positions.length / 3;
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
  const [point, direction] = [new THREE.Vector3(), new THREE.Vector3()];
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    direction.fromBufferAttribute(normal, i);
    surface.uvs.push(...projectUv(point, direction, size));
    surface.positions.push(...point.applyMatrix4(matrix));
    surface.normals.push(...direction.applyMatrix3(normalMatrix).normalize());
  }
  const indices = geometry.index?.array ?? Array.from({ length: position.count }, (_, i) => i);
  for (const index of indices) surface.indices.push(base + index);
}

/** 按法线朝向把网格平铺成以米为单位的 UV，u 沿较长的边，木纹才顺着木料走。 */
function projectUv(point: THREE.Vector3, normal: THREE.Vector3, size: THREE.Vector3): [number, number] {
  const facing = (['x', 'y', 'z'] as const).toSorted((a, b) => Math.abs(normal[b]) - Math.abs(normal[a]))[0];
  const [along, across] = (['x', 'y', 'z'] as const)
    .filter((axis) => axis !== facing)
    .toSorted((a, b) => size[b] - size[a]);
  return [point[along], point[across]];
}

function offsetLastUvs(surface: Surface, geometry: THREE.BufferGeometry, offset: number): void {
  const start = surface.uvs.length - geometry.attributes.position.count * 2;
  for (let i = start; i < surface.uvs.length; i++) surface.uvs[i] += offset;
}

/** 形状和材质都相同的部件共用一个文件，靠它判断。 */
export function hashMesh(mesh: MergedMesh): string {
  const hash = createHash('sha256');
  for (const { material, positions, indices } of mesh) {
    // 不同位置算出来有舍入误差，按毫米比
    hash.update(material.uuid).update(positions.map((value) => Math.round(value * 1000) || 0).join());
    hash.update(indices.join());
  }
  return hash.digest('hex');
}

export async function writeGlb(file: string, name: string, mesh: MergedMesh): Promise<void> {
  const document = new Document();
  const buffer = document.createBuffer();
  const target = document.createMesh(name);
  for (const { material, positions, normals, uvs, indices } of mesh) {
    const attribute = (type: 'VEC2' | 'VEC3', data: number[]): ReturnType<Document['createAccessor']> =>
      document.createAccessor().setBuffer(buffer).setType(type).setArray(new Float32Array(data));
    const index = document
      .createAccessor()
      .setBuffer(buffer)
      .setType('SCALAR')
      .setArray(positions.length / 3 > 65535 ? new Uint32Array(indices) : new Uint16Array(indices));
    target.addPrimitive(
      document
        .createPrimitive()
        .setMaterial(convertMaterial(document, material))
        .setIndices(index)
        .setAttribute('POSITION', attribute('VEC3', positions))
        .setAttribute('NORMAL', attribute('VEC3', normals))
        .setAttribute('TEXCOORD_0', attribute('VEC2', uvs)),
    );
  }
  document.createScene(name).addChild(document.createNode(name).setMesh(target));
  document.createExtension(EXTMeshoptCompression).setRequired(true);
  await MeshoptEncoder.ready;
  const io = new NodeIO()
    .registerExtensions([EXTMeshoptCompression])
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
  await io.write(file, document);
}

/** 灰模自己的颜色也带上，没有对应正式材质的部件先用它。 */
function convertMaterial(document: Document, source: THREE.MeshStandardMaterial): Material {
  return document
    .createMaterial(source.name || 'ford')
    .setBaseColorFactor([source.color.r, source.color.g, source.color.b, 1])
    .setEmissiveFactor([source.emissive.r, source.emissive.g, source.emissive.b])
    .setRoughnessFactor(source.roughness)
    .setMetallicFactor(source.metalness)
    .setDoubleSided(true);
}
