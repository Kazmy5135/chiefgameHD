import type { RenderGraph } from '#engine';

const SIZE = 64;

/** 平铺噪声体：第一帧在显卡上算好，之后只读。 */
export class NoiseVolumes {
  private readonly shape: GPUTexture;
  private readonly curl: GPUTexture;
  private isBaked = false;

  constructor(device: GPUDevice) {
    const create = (label: string, format: GPUTextureFormat): GPUTexture =>
      device.createTexture({
        label,
        format,
        size: [SIZE, SIZE, SIZE],
        dimension: '3d',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
      });
    this.shape = create('vfx.shapeNoise', 'rgba8unorm');
    this.curl = create('vfx.curlNoise', 'rgba16float');
  }

  /** 每帧调用一次，之后着色器里声明 shapeNoise、curlNoise 就能用。 */
  share(graph: RenderGraph): void {
    const shapeNoise = graph.external('vfx.shapeNoise', this.shape);
    const curlNoise = graph.external('vfx.curlNoise', this.curl);
    if (!this.isBaked) {
      graph.compute({
        name: 'vfx.bakeNoise',
        shader: { path: 'plugins/vfx/shaders/bake_noise.wgsl' },
        bindings: { shapeOutput: shapeNoise, curlOutput: curlNoise },
        dispatch: { over: shapeNoise },
      });
      this.isBaked = true;
    }
    Object.assign(graph.shared, { shapeNoise, curlNoise });
  }
}
