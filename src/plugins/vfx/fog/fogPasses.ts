import type { FrameContext, RenderGraph } from '#engine';
import type { VfxQuality } from '../quality.ts';
import type { Atmosphere } from './atmosphere.ts';
import { collectFogBanks } from './fogBanks.ts';

const SHADERS = 'plugins/vfx/shaders/fog';

/**
 * 体素雾：注入 → 逐层累加 → 盖到画面。累加的结果留给后面的半透明物用。
 * 噪声体和汽浓度网格要先放进 graph.shared。
 */
export function addFogPasses(
  graph: RenderGraph,
  frame: FrameContext,
  quality: VfxQuality,
  atmosphere: Atmosphere,
): void {
  const [width, height, layers] = quality.fogGrid;
  const volume = { format: 'rgba16float', size: [width, height], layers, dimension: '3d' } as const;

  const medium = graph.history('vfx.fogMedium', volume);
  // 截图累积时每帧独立取样，由引擎求平均；混进上一帧反而会糊
  const usesHistory = medium.valid && frame.accumulation === undefined;
  graph.compute({
    name: 'vfx.fogInject',
    shader: { path: `${SHADERS}/inject.wgsl`, defines: { SHADOW_SAMPLES: '1u' } },
    bindings: {
      previousMedium: medium.previous,
      output: medium.current,
      reprojection: { historyWeight: usesHistory ? quality.fogHistory : 0 },
      atmosphere: { ...atmosphere },
      fogBanks: { ...collectFogBanks(frame.world, frame.view.position, frame.weather.state.steam) },
    },
    dispatch: { over: medium.current },
  });

  const integrated = graph.texture('vfx.fogVolume', volume);
  graph.compute({
    name: 'vfx.fogIntegrate',
    shader: { path: `${SHADERS}/integrate.wgsl` },
    bindings: { medium: medium.current, output: integrated },
    dispatch: { groups: [Math.ceil(width / 8), Math.ceil(height / 8), 1] },
  });
  graph.shared.fogVolume = integrated;

  graph.fullscreen({
    name: 'vfx.fogApply',
    shader: { path: `${SHADERS}/apply.wgsl` },
    color: [{ target: frame.targets.hdr }],
    blend: {
      color: { srcFactor: 'one', dstFactor: 'src-alpha', operation: 'add' },
      alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
    },
  });
}
