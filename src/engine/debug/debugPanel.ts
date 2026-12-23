import type { Engine } from '../engine.ts';
import { createElement, createSelect, createSlider } from './dom.ts';

const REFRESH_MS = 400;
const NO_TEXTURE = '最终画面';

/** 调试面板：机位、天气时刻、逐 pass 毫秒数、查看任意中间纹理。按 ` 键开关。 */
export class DebugPanel {
  private readonly engine: Engine;
  private readonly root = createElement('aside', { id: 'debug' });
  private readonly timings = createElement('pre');
  private readonly textures: HTMLSelectElement;
  private readonly clock: HTMLInputElement;
  private readonly view = { scale: 1, layer: 0, mip: 0 };
  private isScrubbing = false;

  constructor(engine: Engine) {
    this.engine = engine;
    const { weather, shots, defaultShot } = engine;
    const shotSelect = createSelect('机位', Object.keys(shots), (name) => engine.selectShot(name));
    shotSelect.select.value = defaultShot;
    const clock = createSlider('天气时刻', { min: 0, max: weather.period, step: 0.1, value: 0 }, (phase) => {
      weather.offset += phase - weather.phase(engine.clock.time);
    });
    this.clock = clock.input;
    this.clock.addEventListener('pointerdown', () => (this.isScrubbing = true));
    this.clock.addEventListener('pointerup', () => (this.isScrubbing = false));
    const textures = createSelect('查看纹理', [NO_TEXTURE], () => this.applyView());
    this.textures = textures.select;
    this.root.append(shotSelect.row, clock.row, textures.row, ...this.viewSliders(), this.timings);
    document.body.append(this.root);
    window.addEventListener('keydown', ({ code }) => {
      if (code === 'Backquote') this.root.hidden = !this.root.hidden;
    });
    window.setInterval(() => this.refresh(), REFRESH_MS);
  }

  private viewSliders(): HTMLElement[] {
    const update = (key: 'scale' | 'layer' | 'mip', transform = (value: number) => value) => {
      return (value: number): void => {
        this.view[key] = transform(value);
        this.applyView();
      };
    };
    const scale = { min: -10, max: 10, step: 0.5, value: 0 };
    const index = { min: 0, max: 63, step: 1, value: 0 };
    return [
      createSlider(
        '亮度（2 的幂）',
        scale,
        update('scale', (power) => 2 ** power),
      ).row,
      createSlider('层', index, update('layer')).row,
      createSlider('mip', { ...index, max: 11 }, update('mip')).row,
    ];
  }

  private applyView(): void {
    const texture = this.textures.value;
    this.engine.renderer.debugView = texture === NO_TEXTURE ? undefined : { texture, ...this.view };
  }

  private refresh(): void {
    if (this.root.hidden) return;
    const { renderer, weather, clock, textures } = this.engine;
    if (!this.isScrubbing) this.clock.value = String(weather.phase(clock.time));
    this.updateTextureNames(renderer.textureNames);
    const rows = [...renderer.timer.milliseconds];
    const total = rows.reduce((sum, [, ms]) => sum + ms, 0);
    const lines = [...rows, ['合计', total] as const].map(
      ([name, ms]) => `${ms.toFixed(2).padStart(6)}  ${name}`,
    );
    const { total: used, budget } = textures.usage;
    this.timings.textContent = [...lines, `贴图 ${used.toFixed(0)} / ${budget} MB`].join('\n');
  }

  private updateTextureNames(names: readonly string[]): void {
    const options = [NO_TEXTURE, ...names];
    if (options.length === this.textures.options.length) return;
    const { value } = this.textures;
    this.textures.replaceChildren(...options.map((name) => new Option(name)));
    this.textures.value = options.includes(value) ? value : NO_TEXTURE;
  }
}
