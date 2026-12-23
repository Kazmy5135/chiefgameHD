import type { Weather } from '#engine';

/** 雨强超过它才算在下，和怪物躲雨用的是同一个数。 */
const RAIN_THRESHOLD = 0.15;
const SCAN_STEP = 0.25;

/** 一句话说清现在的天气，和离变天还有多久。 */
export function describeWeather(weather: Pick<Weather, 'period' | 'sample'>, phase: number): string {
  const isRainingAt = (time: number): boolean => weather.sample(time % weather.period).rain > RAIN_THRESHOLD;
  const isRaining = isRainingAt(phase);
  for (let ahead = 0; ahead < weather.period; ahead += SCAN_STEP) {
    if (isRainingAt(phase + ahead) === isRaining) continue;
    const seconds = Math.ceil(ahead);
    return isRaining ? `黑雨，${seconds} 秒后停` : `停雨，${seconds} 秒后下`;
  }
  return isRaining ? '黑雨' : '停雨';
}

/** 雨强随时间的轮廓，画在 0–width × 0–height 的盒子里，雨越大越高。SVG path 的 d。 */
export function rainOutline(
  weather: Pick<Weather, 'period' | 'sample'>,
  width: number,
  height: number,
): string {
  const count = Math.ceil(weather.period / SCAN_STEP);
  const points = Array.from({ length: count + 1 }, (_, i) => {
    const time = Math.min((i / count) * weather.period, weather.period - 1e-3);
    const { rain } = weather.sample(time);
    return `${((i / count) * width).toFixed(1)} ${((1 - rain) * height).toFixed(1)}`;
  });
  return `M0 ${height}L${points.join('L')}L${width} ${height}Z`;
}
