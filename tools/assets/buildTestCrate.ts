/**
 * 生成 public/assets/models/test_crate.glb：一只带底色、法线、粗糙度贴图的铆钉铁箱，
 * 用来检查内嵌贴图的读取和 BC 压缩。运行：
 *   node tools/assets/buildTestCrate.ts && pnpm textures public/assets/models/test_crate.glb
 */
import path from 'node:path';
import { Document, NodeIO, type Texture } from '@gltf-transform/core';
import * as THREE from 'three';
import sharp from 'sharp';
import { ROOT } from '../lib/paths.ts';

const SIZE = 512;
const EDGE = 0.6;
const FRAME = 0.12;
const RIVET_RADIUS = 0.022;
const RIVETS_PER_SIDE = 5;

/** 从某处高度算出的一个像素：底色、粗糙度、金属度。 */
interface Texel {
  readonly color: readonly number[];
  readonly roughness: number;
  readonly metallic: number;
}

/** 箱面的高度，单位是边长：边框凸起，框上有一圈铆钉。 */
function heightAt(u: number, v: number): number {
  const toEdge = Math.min(u, v, 1 - u, 1 - v);
  const frame = THREE.MathUtils.smoothstep(FRAME - toEdge, 0, 0.012) * 0.012;
  return frame + rivetAt(u, v) * 0.012;
}

/** 铆钉的半球，0–1。 */
function rivetAt(u: number, v: number): number {
  let height = 0;
  for (let i = 0; i < RIVETS_PER_SIDE; i++) {
    const along = FRAME / 2 + (i * (1 - FRAME)) / (RIVETS_PER_SIDE - 1);
    for (const across of [FRAME / 2, 1 - FRAME / 2]) {
      const nearest = Math.min(Math.hypot(u - along, v - across), Math.hypot(u - across, v - along));
      height = Math.max(height, Math.sqrt(Math.max(0, 1 - (nearest / RIVET_RADIUS) ** 2)));
    }
  }
  return height;
}

function texelAt(u: number, v: number): Texel {
  const isFrame = Math.min(u, v, 1 - u, 1 - v) < FRAME;
  if (rivetAt(u, v) > 0) return { color: [150, 118, 72], roughness: 0.35, metallic: 1 };
  // 面板上漆，有几道竖着淌下来的锈
  const rust = Math.max(0, Math.sin(u * 37) * Math.sin(u * 13 + 1) - 0.35) * (1 - v * 0.6);
  const paint = isFrame ? [62, 58, 52] : [70, 92, 84];
  const color = paint.map((value, c) => THREE.MathUtils.lerp(value, [120, 58, 26][c], Math.min(1, rust * 2)));
  return { color, roughness: isFrame ? 0.5 : 0.6 + rust * 0.3, metallic: isFrame ? 1 : 0 };
}

const document = new Document();
const material = document
  .createMaterial('crate')
  .setBaseColorTexture(await paint('crate_color', (u, v) => texelAt(u, v).color))
  .setNormalTexture(await paint('crate_normal', normalAt))
  .setMetallicRoughnessTexture(
    await paint('crate_orm', (u, v) => {
      const { roughness, metallic } = texelAt(u, v);
      return [255, roughness * 255, metallic * 255];
    }),
  );
const buffer = document.createBuffer();
const box = new THREE.BoxGeometry(EDGE, EDGE, EDGE);
const attribute = (name: string, type: 'VEC2' | 'VEC3'): ReturnType<Document['createAccessor']> =>
  document
    .createAccessor()
    .setType(type)
    .setArray(Float32Array.from(box.getAttribute(name).array))
    .setBuffer(buffer);
const primitive = document
  .createPrimitive()
  .setMaterial(material)
  .setIndices(document.createAccessor().setArray(Uint16Array.from(box.getIndex()!.array)).setBuffer(buffer))
  .setAttribute('POSITION', attribute('position', 'VEC3'))
  .setAttribute('NORMAL', attribute('normal', 'VEC3'))
  .setAttribute('TEXCOORD_0', attribute('uv', 'VEC2'));
const node = document.createNode('crate').setMesh(document.createMesh('crate').addPrimitive(primitive));
document.createScene().addChild(node);
await new NodeIO().write(path.join(ROOT, 'public/assets/models/test_crate.glb'), document);

/** glTF 约定绿通道朝上，贴图的 v 朝下。 */
function normalAt(u: number, v: number): number[] {
  const step = 1 / SIZE;
  const slopeU = (heightAt(u + step, v) - heightAt(u - step, v)) / (2 * step);
  const slopeV = (heightAt(u, v + step) - heightAt(u, v - step)) / (2 * step);
  return new THREE.Vector3(-slopeU, slopeV, 1)
    .normalize()
    .toArray()
    .map((value) => (value + 1) * 127.5);
}

async function paint(name: string, shade: (u: number, v: number) => readonly number[]): Promise<Texture> {
  const pixels = new Uint8Array(SIZE * SIZE * 3);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++)
      pixels.set(shade((x + 0.5) / SIZE, (y + 0.5) / SIZE).map(Math.round), (y * SIZE + x) * 3);
  }
  const png = await sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 3 } })
    .png()
    .toBuffer();
  return document.createTexture(name).setImage(new Uint8Array(png)).setMimeType('image/png');
}
