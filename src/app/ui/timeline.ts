import type { Weather } from '#engine';
import type { WeatherControl } from '../weatherControl.ts';
import { element } from './element.ts';
import { describeWeather, rainOutline } from './forecast.ts';

const OUTLINE = [1000, 100] as const;
const SVG = 'http://www.w3.org/2000/svg';

/** 一轮天气的时间条：轮廓是雨有多大，拖到哪一秒就是哪一秒的天。 */
export class Timeline {
  readonly root: HTMLElement;
  private readonly weather: Weather;
  private readonly control: WeatherControl;
  private readonly slider: HTMLInputElement;
  private readonly caption = element('output', { className: 'caption' });
  private readonly playButton = element('button', { type: 'button', className: 'play' });

  constructor(weather: Weather, control: WeatherControl) {
    this.weather = weather;
    this.control = control;
    this.slider = element(
      'input',
      { type: 'range', min: '0', max: String(weather.period), step: '0.1' },
      [],
      {
        'aria-label': '天气时刻',
      },
    );
    this.slider.addEventListener('input', () => control.seek(this.slider.valueAsNumber % weather.period));
    this.slider.addEventListener('change', () => this.slider.blur());
    this.playButton.addEventListener('click', () => {
      this.playButton.blur();
      control.toggle();
    });
    const track = element('div', { className: 'track' }, [this.outline(), this.slider]);
    this.root = element('div', { className: 'timeline' }, [this.playButton, track, this.caption]);
  }

  refresh(): void {
    const { phase, isPaused } = this.control;
    this.slider.value = String(phase);
    this.caption.textContent = describeWeather(this.weather, phase);
    const label = isPaused ? '让天气接着走（空格）' : '停住天气（空格）';
    this.playButton.title = label;
    this.playButton.setAttribute('aria-label', label);
    this.playButton.dataset.state = isPaused ? 'paused' : 'playing';
  }

  private outline(): SVGSVGElement {
    const [width, height] = OUTLINE;
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', rainOutline(this.weather, width, height));
    svg.append(path);
    return svg;
  }
}
