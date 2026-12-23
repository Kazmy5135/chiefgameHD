import { usageFor, type RenderGraph } from '../../graph/index.ts';
import type { FrameContext } from '../feature.ts';
import { computeCascades, SUN_CASCADES, type SunCascade } from '../sunCascades.ts';
import { drawShadowLayer } from './shadows.ts';

/** 正交投影的深度是线性的，16 位在 250 米里能分辨 4 毫米；省一半显存，见架构文档「显存」。 */
const FORMAT: GPUTextureFormat = 'depth16unorm';
/** 每级隔几帧重画。远处两级一个纹素好几厘米，晚一帧看不出来，错开画，每帧省下一级。 */
const INTERVALS = [1, 1, 2, 2] as const;

/** 主光的级联阴影，跨帧留着；没轮到重画的那级沿用上次的图和矩阵。 */
export class SunShadows {
  private readonly texture: GPUTexture;
  private readonly size: number;
  private drawn: SunCascade[] = [];

  constructor(device: GPUDevice, size: number) {
    this.size = size;
    this.texture = device.createTexture({
      label: 'sun shadow map',
      format: FORMAT,
      size: [size, size, SUN_CASCADES],
      usage: usageFor(FORMAT, '2d'),
    });
  }

  /** 切镜头、换场景后调用，下一帧全部重画。 */
  reset(): void {
    this.drawn = [];
  }

  addPasses(graph: RenderGraph, frame: FrameContext): void {
    const map = graph.external('sunShadowMap', this.texture);
    const wanted = computeCascades(frame.view, frame.weather.state.sunDirection, this.size);
    const cascades = wanted.map((cascade, layer) => {
      const known = this.drawn[layer];
      if (known && !isDue(layer, frame.frameIndex)) return known;
      const view = frame.createView(cascade.camera);
      drawShadowLayer(graph, frame, { name: 'engine.sunShadow', target: map.view({ layer }), view });
      return cascade;
    });
    this.drawn = cascades;
    graph.shared.sunShadowMap = map;
    graph.shared.sunShadow = {
      matrices: cascades.flatMap(({ matrix }) => [...matrix]),
      splits: wanted.map(({ split }) => split),
      texelSizes: cascades.map(({ texelSize }) => texelSize),
    };
  }
}

function isDue(layer: number, frameIndex: number): boolean {
  return (frameIndex + layer) % INTERVALS[layer] === 0;
}
