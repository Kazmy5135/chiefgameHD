/**
 * 生成 public/assets/models/test_tentacle.glb：一条带骨骼、动画、两种材质的触腕，
 * 用来测 glTF 加载、蒙皮、多材质。运行：node tools/assets/buildTestTentacle.ts
 */
import path from 'node:path';
import { Document, NodeIO, type Accessor } from '@gltf-transform/core';
import { mat4, quat } from 'wgpu-matrix';
import { ROOT } from '../lib/paths.ts';

const JOINTS = 8;
const LENGTH = 1.5;
const RINGS = 48;
const SIDES = 24;
const RADIUS = 0.16;
const KEYS = 24;
const DURATION = 3;

const document = new Document();
const buffer = document.createBuffer();
const accessor = (
  type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4',
  data: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer>,
): Accessor => document.createAccessor().setBuffer(buffer).setType(type).setArray(data);

const shell = document
  .createMaterial('shell')
  .setBaseColorFactor([0.045, 0.022, 0.02, 1])
  .setRoughnessFactor(0.42);
const flesh = document
  .createMaterial('flesh')
  .setBaseColorFactor([0.32, 0.05, 0.04, 1])
  .setRoughnessFactor(0.25);

const skeleton = Array.from({ length: JOINTS }, (_, i) =>
  document.createNode(`joint_${i}`).setTranslation([0, i === 0 ? 0 : LENGTH / JOINTS, 0]),
);
skeleton.forEach((joint, i) => skeleton[i + 1] && joint.addChild(skeleton[i + 1]));

const skin = document.createSkin('tentacle').setInverseBindMatrices(accessor('MAT4', inverseBinds()));
for (const joint of skeleton) skin.addJoint(joint);

const mesh = document.createMesh('tentacle');
// 背面硬壳占大半圈，腹面软肉占剩下的
addStrip(shell, 0, 0.65);
addStrip(flesh, 0.65, 1);

const body = document.createNode('body').setMesh(mesh).setSkin(skin);
document.createScene('scene').addChild(skeleton[0]).addChild(body);
addSway();
await new NodeIO().write(path.join(ROOT, 'public/assets/models/test_tentacle.glb'), document);

function addStrip(material: typeof shell, from: number, to: number): void {
  const sides = Math.round(SIDES * (to - from));
  const [positions, normals, uvs, joints, weights, indices] = [[], [], [], [], [], []] as number[][];
  for (let ring = 0; ring <= RINGS; ring++) {
    const v = ring / RINGS;
    const radius = RADIUS * (1 - v * 0.85) * (material === shell ? 1.06 : 1);
    const position = Math.min(v * JOINTS, JOINTS - 1);
    const joint = Math.min(Math.floor(position), JOINTS - 2);
    for (let side = 0; side <= sides; side++) {
      const angle = (from + ((to - from) * side) / sides) * Math.PI * 2;
      const [x, z] = [Math.sin(angle), Math.cos(angle)];
      positions.push(x * radius, v * LENGTH, z * radius);
      normals.push(x, 0, z);
      uvs.push(side / sides, v * 4);
      joints.push(joint, joint + 1, 0, 0);
      weights.push(1 - (position - joint), position - joint, 0, 0);
    }
  }
  for (let ring = 0; ring < RINGS; ring++) {
    for (let side = 0; side < sides; side++) {
      const a = ring * (sides + 1) + side;
      const b = a + sides + 1;
      indices.push(a, a + 1, b + 1, a, b + 1, b);
    }
  }
  const primitive = document
    .createPrimitive()
    .setMaterial(material)
    .setIndices(accessor('SCALAR', new Uint16Array(indices)))
    .setAttribute('POSITION', accessor('VEC3', new Float32Array(positions)))
    .setAttribute('NORMAL', accessor('VEC3', new Float32Array(normals)))
    .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(uvs)))
    .setAttribute('JOINTS_0', accessor('VEC4', new Uint16Array(joints)))
    .setAttribute('WEIGHTS_0', accessor('VEC4', new Float32Array(weights)));
  mesh.addPrimitive(primitive);
}

function inverseBinds(): Float32Array<ArrayBuffer> {
  const matrices = Array.from({ length: JOINTS }, (_, i) => [
    ...mat4.translation([0, (-i * LENGTH) / JOINTS, 0]),
  ]);
  return new Float32Array(matrices.flat());
}

/** 一道从根到尖传递的弯曲，首尾相接。 */
function addSway(): void {
  const animation = document.createAnimation('sway');
  const times = accessor(
    'SCALAR',
    Float32Array.from({ length: KEYS + 1 }, (_, i) => (i / KEYS) * DURATION),
  );
  skeleton.forEach((joint, i) => {
    const rotations = Array.from({ length: KEYS + 1 }, (_, key) => {
      const phase = (key / KEYS) * Math.PI * 2 - i * 0.6;
      const amount = 0.05 + i * 0.045;
      return [...quat.fromEuler(Math.sin(phase) * amount, 0, Math.cos(phase) * amount + 0.08, 'xyz')];
    });
    const sampler = document
      .createAnimationSampler()
      .setInput(times)
      .setOutput(accessor('VEC4', new Float32Array(rotations.flat())))
      .setInterpolation('LINEAR');
    const channel = document
      .createAnimationChannel()
      .setTargetNode(joint)
      .setTargetPath('rotation')
      .setSampler(sampler);
    animation.addSampler(sampler).addChannel(channel);
  });
}
