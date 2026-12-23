import type { FrameContext, GraphTexture, RenderGraph } from '#engine';
import { mat4, type Mat4 } from 'wgpu-matrix';
import type { RainProfile } from '../config/rainProfile.ts';
import type { WaterRainQuality } from '../quality.ts';
import type { DripField } from './dripField.ts';
import { rainDirection, SHELTER_EXTENT, shelterCamera, type ShelterCamera } from './shelterCamera.ts';

/** 风向转过这么多（方向向量的差）才重画，约 0.6 度。 */
const DIRECTION_TOLERANCE = 0.01;

/** 顺着雨往下看的深度图：任何一点有没有被挡住，全引擎都查它。 */
export class ShelterMap {
  private readonly texture: GPUTexture;
  private readonly interval: number;
  private camera: ShelterCamera | undefined;
  private matrix: Mat4 = mat4.identity();
  private framesSinceDraw = 0;

  constructor(device: GPUDevice, quality: WaterRainQuality) {
    this.interval = quality.shelterInterval;
    this.texture = device.createTexture({
      label: 'rain.shelter',
      format: 'depth32float',
      size: [quality.shelterSize, quality.shelterSize],
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
  }

  /** 场景换了，深度图要重画。 */
  reset(): void {
    this.camera = undefined;
    this.framesSinceDraw = 0;
  }

  register(graph: RenderGraph, frame: FrameContext, rain: RainProfile, drips: DripField): void {
    const shelter = graph.external('rain.shelter', this.texture);
    const camera = this.cameraFor(frame, rain.fallSpeed);
    this.framesSinceDraw++;
    // 截图累积时场景静止，画过一次就够。
    const isDue = this.framesSinceDraw >= this.interval && !frame.accumulation;
    const isStale = camera !== this.camera || isDue;
    if (isStale) this.camera = camera;
    if (isStale) this.draw(graph, frame, shelter, camera);
    graph.shared.rainShelter = shelter;
    graph.shared.rainShelterView = { matrix: this.matrix };
    graph.shared.shelterFrame = {
      inverseMatrix: mat4.inverse(this.matrix),
      texelSize: SHELTER_EXTENT / this.texture.width,
    };
    if (isStale) drips.collect(graph, rain);
  }

  /** 和上次的差得不多就沿用上次的，免得风一动就重画。 */
  private cameraFor({ view, weather }: FrameContext, fallSpeed: number): ShelterCamera {
    const next = shelterCamera(view.position, rainDirection(weather.state.wind, fallSpeed));
    const last = this.camera;
    if (!last) return next;
    const turned = Math.hypot(...next.rainDirection.map((value, i) => value - last.rainDirection[i]));
    const isSamePlace = shelterCamera(view.position, last.rainDirection).view.every(
      (value, i) => value === last.view[i],
    );
    return isSamePlace && turned < DIRECTION_TOLERANCE ? last : next;
  }

  private draw(graph: RenderGraph, frame: FrameContext, target: GraphTexture, camera: ShelterCamera): void {
    const view = frame.createView(camera, target);
    this.framesSinceDraw = 0;
    this.matrix = view.viewProjection;
    graph.raster({
      name: 'rain.shelter',
      shader: frame.scene.shaderFor('depth'),
      frameGroup: view.frameGroup,
      color: [],
      depth: { target, clear: 0 },
      draw: (context) => frame.scene.draw(context, { pass: 'depth', view }),
    });
  }
}
