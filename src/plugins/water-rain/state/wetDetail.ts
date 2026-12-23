import type { RenderGraph } from '#engine';
import { buildMips, mipCount } from '../mips.ts';

const SIZE = 512;

/** 常驻的无缝噪声，第一次用时画好，之后每帧只是引用。 */
export class WetDetail {
  private readonly texture: GPUTexture;
  private painted = false;

  constructor(device: GPUDevice) {
    this.texture = device.createTexture({
      label: 'water.wetDetail',
      format: 'rgba8unorm',
      size: [SIZE, SIZE],
      mipLevelCount: mipCount(SIZE),
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    });
  }

  register(graph: RenderGraph): void {
    const detail = graph.external('water.wetDetail', this.texture);
    graph.shared.wetDetail = detail;
    if (this.painted) return;
    this.painted = true;
    const output = detail.view({ mip: 0 });
    graph.compute({
      name: 'water.wetDetail',
      shader: { path: 'plugins/water-rain/shaders/simulate/wet_detail.wgsl' },
      bindings: { output },
      dispatch: { over: output },
    });
    buildMips(graph, 'water.wetDetail', detail);
  }
}
