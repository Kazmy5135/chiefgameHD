import { WorldMatrix, type FrameContext, type RenderGraph, type World } from '#engine';
import { PREMULTIPLIED } from '../blend.ts';
import { Seep } from '../components.ts';
import type { RainProfile } from '../config/rainProfile.ts';
import {
  drawDrips,
  drawDripSprites,
  DROPS_PER_SITE,
  SITE_BYTES,
  type DripEmitter,
  type DripPass,
} from './dripSprites.ts';

const MAX_SEEPS = 64;

export interface SeepSite {
  readonly position: readonly [x: number, y: number, z: number];
  readonly ground: number;
  readonly flow: number;
}

/** 手摆的渗水点：石缝、触腕、管子接头。和檐口滴水是同一套画法，只是位置来自场景，不看雨。 */
export class SeepField implements DripEmitter {
  private readonly device: GPUDevice;
  private readonly profile: RainProfile;
  private readonly sites: GPUBuffer;
  private count = 0;

  constructor(device: GPUDevice, profile: RainProfile) {
    this.device = device;
    this.profile = profile;
    this.sites = device.createBuffer({
      label: 'rain.seeps',
      size: MAX_SEEPS * SITE_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
  }

  /** 每帧开头读一次场景，会动的渗水点才跟得上。 */
  update(world: World): void {
    const seeps = [...world.query(Seep, WorldMatrix)].map(([, { flow, ground }, { current }]): SeepSite => {
      return { position: [current[12], current[13], current[14]], ground, flow };
    });
    this.count = Math.min(seeps.length, MAX_SEEPS);
    if (this.count > 0) this.device.queue.writeBuffer(this.sites, 0, packSeeps(seeps.slice(0, MAX_SEEPS)));
  }

  drawSprites(graph: RenderGraph, pass: DripPass): void {
    if (this.count === 0) return;
    const { sites, count, profile } = this;
    // 位置是摆好的，不用再按格子挑落水点：把一处放得无限宽，处处都有水。
    const look = { ...profile.seeps, fallWidth: 1e6 };
    const draw = (encoder: GPURenderPassEncoder, perSite: boolean): void =>
      encoder.draw(4, perSite ? count : count * DROPS_PER_SITE);
    drawDripSprites(graph, profile, { sites, runoff: 1, look, draw }, pass);
  }

  draw(graph: RenderGraph, frame: FrameContext): void {
    drawDrips(this, graph, frame, PREMULTIPLIED);
    this.drawSprites(graph, {
      name: 'rain.dripRings',
      shader: 'rain/drip_rings.wgsl',
      blend: PREMULTIPLIED,
      color: { target: frame.targets.hdr },
      depth: { target: frame.targets.depth },
    });
  }
}

/** 按 lib/drips_format.wgsl 的 DripSite 排好。 */
export function packSeeps(seeps: readonly SeepSite[]): ArrayBuffer {
  const data = new ArrayBuffer(seeps.length * SITE_BYTES);
  const floats = new Float32Array(data);
  const integers = new Uint32Array(data);
  seeps.forEach(({ position, ground, flow }, i) => {
    floats.set([...position, ground, 1, 0, flow], i * 8);
    integers[i * 8 + 7] = i * 7919 + 1;
  });
  return data;
}
