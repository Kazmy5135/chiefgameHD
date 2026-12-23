import type { RenderGraph } from '../../graph/index.ts';
import type { WeatherState } from '../../weather/weather.ts';

/** 地面反弹回来的光约是天空的这么多。 */
const GROUND_BOUNCE = 0.2;

/** 没有插件提供时，共享资源的中性默认值：全场露天、没有雾、没有遮蔽、只有天空的环境光。 */
export class NeutralInputs {
  private readonly device: GPUDevice;
  private readonly white: GPUTexture;
  private readonly noFog: GPUTexture;
  private readonly noShelter: GPUTexture;
  private readonly irradiance: readonly GPUTexture[];

  constructor(device: GPUDevice) {
    this.device = device;
    const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
    const volume = (label: string): GPUTexture =>
      device.createTexture({ label, size: [1, 1, 1], dimension: '3d', format: 'rgba32float', usage });
    this.white = device.createTexture({ label: 'neutral white', size: [1, 1], format: 'r8unorm', usage });
    device.queue.writeTexture({ texture: this.white }, new Uint8Array([255]), {}, [1, 1]);
    this.noFog = volume('neutral fog');
    this.write(this.noFog, [0, 0, 0, 1]);
    this.irradiance = ['r', 'g', 'b'].map((channel) => volume(`neutral irradiance ${channel}`));
    this.noShelter = clearedDepth(device);
  }

  share(graph: RenderGraph, weather: WeatherState): void {
    const [r, g, b] = this.irradiance;
    [r, g, b].forEach((texture, channel) => this.write(texture, skyIrradiance(weather, channel)));
    graph.shared.irradianceR = graph.external('neutral.irradianceR', r);
    graph.shared.irradianceG = graph.external('neutral.irradianceG', g);
    graph.shared.irradianceB = graph.external('neutral.irradianceB', b);
    graph.shared.irradianceVolume = { origin: [0, 0, 0], size: [1, 1, 1] };
    graph.shared.ambientOcclusion = graph.external('neutral.white', this.white);
    graph.shared.fogVolume = graph.external('neutral.fog', this.noFog);
    graph.shared.rainShelter = graph.external('neutral.rainShelter', this.noShelter);
    graph.shared.rainShelterView = { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
  }

  private write(texture: GPUTexture, texel: readonly number[]): void {
    this.device.queue.writeTexture({ texture }, new Float32Array(texel), {}, [1, 1, 1]);
  }
}

/** 上半球是天空、下半球是地面反弹，合成 indirect.wgsl 的 [方向系数 xyz, 平均值]。 */
function skyIrradiance({ skyZenith, skyHorizon }: WeatherState, channel: number): number[] {
  const up = skyZenith[channel] * 0.6 + skyHorizon[channel] * 0.4;
  const down = up * GROUND_BOUNCE;
  return [0, (up - down) / 2, 0, (up + down) / 2];
}

/** 1×1、值为 0（最远）的深度，等于头顶什么都没有。 */
function clearedDepth(device: GPUDevice): GPUTexture {
  const texture = device.createTexture({
    label: 'neutral rain shelter',
    size: [1, 1],
    format: 'depth32float',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
  });
  const encoder = device.createCommandEncoder();
  const attachment = { view: texture.createView(), depthClearValue: 0 };
  encoder
    .beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: { ...attachment, depthLoadOp: 'clear', depthStoreOp: 'store' },
    })
    .end();
  device.queue.submit([encoder.finish()]);
  return texture;
}
