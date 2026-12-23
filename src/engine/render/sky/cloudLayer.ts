import { vec3 } from 'wgpu-matrix';
import type { UniformValues } from '../../gpu/structLayout.ts';
import type { Weather } from '../../weather/weather.ts';

/** 对应 cloud_field.wgsl 的 CloudLayer：某一刻的云层。画一轮要很多帧，这期间都用开始时的这一份。 */
export function cloudLayerAt(weather: Weather, time: number): UniformValues {
  const { clouds, state } = weather;
  const { gapDirection, drift, churn, thickness, puffSize, gapRadius, extinction, brightness } = clouds;
  const scaled = (color: readonly number[], gain: number): number[] => color.map((value) => value * gain);
  return {
    gapDirection: [...vec3.normalize(gapDirection)],
    gapRadius,
    gap: state.cloudGap,
    drift: driftedBy(drift, time),
    base: state.cloudBase,
    thickness,
    puffSize,
    cover: state.cloudCover,
    extinction,
    churn: churn * time,
    skylight: scaled(state.skyZenith, brightness.skylight),
    gapLight: scaled(state.sunColor, state.sunIlluminance * brightness.gap),
    haze: scaled(state.skyHorizon, brightness.haze),
    bounce: scaled(state.skyZenith, brightness.bounce),
  };
}

export function driftedBy([x, z]: readonly [number, number], seconds: number): [number, number] {
  return [x * seconds, z * seconds];
}
