import type { Bindings, FrameContext, RenderGraph } from '#engine';
import { VOLUME_COUNTS, VOXEL_SIZE, volumeOrigin } from './probeLayout.ts';

/** 平时分这么多帧轮完一遍，每帧隔这么多层算一层。探针自己变得慢，看不出先后。 */
const FRAMES_PER_ROUND = 4;
/** 与 shaders/probes/volume.wgsl 一致。 */
const GROUP_SIZE = 4;

/** 给雾和粒子用的辐照度体，写进共享资源 irradiance*。 */
export class IrradianceVolume {
  private readonly channels: readonly GPUTexture[];
  private origin: readonly number[] = [];

  constructor(device: GPUDevice) {
    this.channels = ['R', 'G', 'B'].map((name) =>
      device.createTexture({
        label: `gi.irradiance${name}`,
        format: 'rgba16float',
        dimension: '3d',
        size: [...VOLUME_COUNTS],
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
      }),
    );
  }

  /** needsAll：探针变得多，这一帧要整块重算。换了位置时也一样。 */
  addPasses(graph: RenderGraph, { view, levels, frameIndex }: FrameContext, needsAll: boolean): void {
    const origin = volumeOrigin(view.position, levels.lowestGround);
    const isMoved = origin.some((value, axis) => value !== this.origin[axis]);
    this.origin = origin;
    const stride = needsAll || isMoved ? 1 : FRAMES_PER_ROUND;
    const [outputR, outputG, outputB] = this.channels.map((texture) =>
      graph.external(texture.label, texture),
    );
    const [width, height, depth] = VOLUME_COUNTS;
    graph.compute({
      name: 'gi.volume',
      shader: { path: 'plugins/lighting-gi/shaders/probes/volume.wgsl' },
      bindings: {
        params: { origin, voxelSize: VOXEL_SIZE, firstLayer: frameIndex % stride, layerStride: stride },
        outputR,
        outputG,
        outputB,
      },
      dispatch: { groups: [width / GROUP_SIZE, height / GROUP_SIZE, depth / stride / GROUP_SIZE] },
    });
    Object.assign(graph.shared, {
      irradianceR: outputR,
      irradianceG: outputG,
      irradianceB: outputB,
      irradianceVolume: { origin, size: VOLUME_COUNTS.map((count) => count * VOXEL_SIZE) },
    } satisfies Bindings);
  }
}
