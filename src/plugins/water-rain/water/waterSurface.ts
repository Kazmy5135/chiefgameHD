import type { Bindings, FrameContext, GraphTexture, RenderGraph } from '#engine';
import { ADDITIVE } from '../blend.ts';
import type { WaterProfile } from '../config/waterProfile.ts';
import { buildMips, mipCount } from '../mips.ts';
import type { WaterRainQuality } from '../quality.ts';
import { causticFocus } from './caustics.ts';
import { mirrorCamera } from './mirrorCamera.ts';
import { buildRadialGrid, type RadialGrid } from './radialGrid.ts';

/** 脚下的网格有多密、铺到多远，米。 */
const GRID_SPACING = 0.035;
const GRID_RADIUS = 1500;
/** 雨大过这个值，倒影就碎得看不出细节了。 */
const STORM = 0.6;
/** 倒影图比画面多画的一圈。 */
const MIRROR_MARGIN = 0.1;
/** 水面反上来的光纹管到多高，米：够到大铜罩的檐底。 */
const BOUNCE_REACH = 7;

/** 把水面画进场景：先把光纹反到檐底和墙上，再画水面本身。 */
export class WaterSurfacePass {
  private readonly quality: WaterRainQuality;
  private readonly defines: { readonly SHADOW_SAMPLES: number };
  private readonly grid: RadialGrid;
  private readonly indices: GPUBuffer;

  constructor(device: GPUDevice, quality: WaterRainQuality) {
    this.quality = quality;
    this.defines = { SHADOW_SAMPLES: quality.shadowSamples };
    this.grid = buildRadialGrid(quality.meshRings, quality.meshSegments, GRID_SPACING, GRID_RADIUS);
    this.indices = device.createBuffer({
      label: 'water.grid',
      size: this.grid.indices.byteLength,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    device.queue.writeBuffer(this.indices, 0, this.grid.indices);
  }

  register(
    graph: RenderGraph,
    frame: FrameContext,
    water: WaterProfile,
    gleams: readonly (readonly number[])[],
  ): void {
    this.drawBounce(graph, frame, water, gleams);
    const mirror = this.quality.planarScale > 0 ? this.drawMirror(graph, frame) : undefined;
    this.drawSurface(graph, frame, water, mirror);
  }

  private drawBounce(
    graph: RenderGraph,
    frame: FrameContext,
    water: WaterProfile,
    gleams: readonly (readonly number[])[],
  ): void {
    const { hdr } = frame.targets;
    const { bounceStep } = this.quality;
    const defines = { BOUNCE_STEP: bounceStep };
    const light = graph.texture('water.bounce', {
      format: hdr.desc.format,
      size: [Math.ceil(hdr.width / bounceStep), Math.ceil(hdr.height / bounceStep)],
    });
    graph.fullscreen({
      name: 'water.bounce',
      shader: {
        path: 'plugins/water-rain/shaders/water/bounce.wgsl',
        defines: { ...this.defines, ...defines },
      },
      bindings: {
        bounce: {
          focus: causticFocus(water),
          gain: water.caustics.gain,
          refractiveIndex: water.medium.refractiveIndex,
          reach: BOUNCE_REACH,
          sunReach: water.caustics.sunReach,
          gleamCount: gleams.length,
          gleams: gleams.flat(),
        },
      },
      color: [{ target: light, clear: { r: 0, g: 0, b: 0, a: 0 } }],
    });
    graph.fullscreen({
      name: 'water.bounce',
      shader: { path: 'plugins/water-rain/shaders/water/bounce_apply.wgsl', defines },
      bindings: { bounceLight: light },
      color: [{ target: hdr }],
      blend: ADDITIVE,
    });
  }

  /** 从水面底下往上看，把场景再画一遍。 */
  private drawMirror(graph: RenderGraph, frame: FrameContext): Mirror {
    const { hdr, depth } = frame.targets;
    const { planarScale, stormPlanarScale } = this.quality;
    const scale = isStorm(frame) ? stormPlanarScale : planarScale;
    const scaled = (length: number): number => Math.ceil(length * scale);
    const [width, height] = [scaled(hdr.width), scaled(hdr.height)];
    const size = [width, height] as const;
    const view = frame.createView(mirrorCamera(frame.view, frame.levels.water, MIRROR_MARGIN), {
      width,
      height,
    });
    const color = graph.texture('water.mirror', {
      format: hdr.desc.format,
      size,
      mips: mipCount(Math.min(...size)),
    });
    const base = color.view({ mip: 0 });
    graph.fullscreen({
      name: 'water.mirror',
      shader: { path: 'plugins/water-rain/shaders/water/mirror_sky.wgsl' },
      frameGroup: view.frameGroup,
      color: [{ target: base, clear: { r: 0, g: 0, b: 0, a: 1 } }],
    });
    const forward = { frameGroup: view.frameGroup, bindings: { clusters: frame.clusterLights(graph, view) } };
    const mirrorDepth = graph.texture('water.mirrorDepth', { format: depth.desc.format, size });
    graph.raster({
      name: 'water.mirror',
      shader: frame.scene.shaderFor('forward'),
      ...forward,
      color: [{ target: base }],
      depth: { target: mirrorDepth, clear: 0 },
      draw: (context) => frame.scene.draw(context, { pass: 'forward', view }),
    });
    // 炉门、灯罩都是玻璃，少了它们水里就没有最亮的那几处倒影。
    graph.raster({
      name: 'water.mirror',
      shader: frame.scene.shaderFor('forward'),
      ...forward,
      color: [{ target: base }],
      depth: { target: mirrorDepth, readOnly: true },
      draw: (context) => frame.scene.draw(context, { pass: 'forward', view, set: 'transparent' }),
    });
    buildMips(graph, 'water.mirrorMips', color);
    return { viewProjection: view.viewProjection, bindings: { mirrorColor: color, mirrorDepth } };
  }

  private drawSurface(
    graph: RenderGraph,
    frame: FrameContext,
    water: WaterProfile,
    mirror: Mirror | undefined,
  ): void {
    const shader = {
      path: 'plugins/water-rain/shaders/water/water.wgsl',
      defines: {
        ...this.defines,
        PLANAR: mirror !== undefined,
      },
    };
    const { hdr, motion, depth } = frame.targets;
    const background = graph.copy('water.background', hdr);
    if (!mirror) drawGlass(graph, frame, background);
    graph.raster({
      name: 'water.surface',
      shader,
      bindings: {
        background,
        sceneDepth: graph.copy('water.sceneDepth', depth),
        look: {
          ...lookUniforms(water),
          reflectionTaps: isStorm(frame) ? this.quality.stormReflectionTaps : this.quality.reflectionTaps,
          gridSpacing: GRID_SPACING,
          gridGrowth: this.grid.growth,
          gridSegments: this.grid.segments,
          mirrorViewProjection: mirror?.viewProjection ?? frame.view.viewProjection,
        },
        ...mirror?.bindings,
      },
      color: [{ target: hdr }, { target: motion }],
      depth: { target: depth },
      draw: ({ encoder, setPipeline }) => {
        setPipeline({ shader });
        encoder.setIndexBuffer(this.indices, 'uint32');
        encoder.drawIndexed(this.grid.indices.length);
      },
    });
  }
}

function isStorm({ weather }: FrameContext): boolean {
  return weather.state.rain > STORM;
}

/** 屏幕空间反射只看得见背景里有的东西，而炉门、灯罩的玻璃要到水面之后才画，所以先画进背景。 */
function drawGlass(graph: RenderGraph, frame: FrameContext, background: GraphTexture): void {
  graph.raster({
    name: 'water.background',
    shader: frame.scene.shaderFor('forward'),
    color: [{ target: background }],
    depth: { target: frame.targets.depth, readOnly: true },
    draw: (context) => frame.scene.draw(context, { pass: 'forward', view: frame.view, set: 'transparent' }),
  });
}

interface Mirror {
  readonly viewProjection: ArrayLike<number>;
  readonly bindings: Bindings & { readonly mirrorColor: GraphTexture; readonly mirrorDepth: GraphTexture };
}

function lookUniforms(water: WaterProfile): Record<string, number | readonly number[]> {
  const { medium, foam, film, sun } = water;
  return {
    absorption: medium.absorption,
    scattering: medium.scattering,
    skyGlow: medium.skyGlow,
    refractiveIndex: medium.refractiveIndex,
    siltColor: medium.silt.color,
    siltAmount: medium.silt.amount,
    siltDepth: medium.silt.depth,
    contactWidth: foam.contactWidth,
    foamColor: foam.color,
    sunSpread: sun.spread,
    sunBeam: sun.beam,
    lampGain: water.lampGain,
    foamCoverage: foam.coverage,
    rainFroth: foam.rain,
    rainPits: foam.pits,
    spray: foam.spray,
    filmThickness: film.thickness,
    iridescence: film.iridescence,
    causticFocus: causticFocus(water),
  };
}
