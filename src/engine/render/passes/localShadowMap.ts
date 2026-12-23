import { usageFor, type RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';
import type { EngineQuality } from '../quality.ts';
import type { View } from '../view.ts';
import { drawShadowLayer } from './shadows.ts';

const FORMAT: GPUTextureFormat = 'depth32float';

/** 某一层上次画的是什么。 */
interface DrawnLayer {
  readonly viewProjection: ArrayLike<number>;
  readonly casters: readonly unknown[];
}

/** 局部灯的阴影图，一直留着：灯没动、照到的东西也没动的层沿用以前画的。 */
export class LocalShadowMap {
  private readonly texture: GPUTexture;
  private readonly drawn: (DrawnLayer | undefined)[] = [];

  constructor(device: GPUDevice, { localShadowSize: size, localShadowLayers: layers }: EngineQuality) {
    this.texture = device.createTexture({
      label: 'local shadow map',
      format: FORMAT,
      size: [size, size, layers],
      usage: usageFor(FORMAT, '2d'),
    });
  }

  /** 换场景时调用，新旧场景的实体编号可能一样。 */
  reset(): void {
    this.drawn.length = 0;
  }

  /** 第几个视角就画到第几层。 */
  addPasses(graph: RenderGraph, frame: FrameContext, views: readonly View[]): void {
    const map = graph.external('localShadowMap', this.texture);
    views.forEach((view, layer) => {
      const casters = frame.scene.stillCasters(view);
      const known = this.drawn[layer];
      if (
        casters &&
        known &&
        isSame(casters, known.casters) &&
        isSame(view.viewProjection, known.viewProjection)
      )
        return;
      this.drawn[layer] = casters && { casters, viewProjection: view.viewProjection };
      drawShadowLayer(graph, frame, { name: 'engine.localShadow', target: map.view({ layer }), view });
    });
    graph.shared.localShadowMap = map;
  }
}

function isSame(a: ArrayLike<unknown>, b: ArrayLike<unknown>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
