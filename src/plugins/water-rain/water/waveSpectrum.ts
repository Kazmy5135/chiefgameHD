import type { Random } from '#engine';
import type { WaterProfile } from '../config/waterProfile.ts';

/** 与 patch_swell.wgsl 的 WAVES 相同。 */
export const WAVE_COUNT = 32;
const GRAVITY = 9.81;
/** 表面张力除以密度，米³/秒²；只影响几厘米以下的短波。 */
const CAPILLARITY = 7.3e-5;
const TAU = Math.PI * 2;

/** 一列正弦波。波数是 2π/tile 的整数倍，所以图案能无缝平铺。 */
export interface Wave {
  readonly cyclesX: number;
  readonly cyclesZ: number;
  /** 弧度/米。 */
  readonly wavenumber: number;
  /** 弧度/秒。 */
  readonly frequency: number;
  readonly phase: number;
}

export function buildWaves(swell: WaterProfile['swell'], random: Random): Wave[] {
  const [shortest, longest] = swell.wavelength;
  const waves: Wave[] = [];
  const used = new Set<string>();
  // 波长按对数均匀铺开，方向绕主方向散开；取整后撞在一起的丢掉重抽。
  for (let attempt = 0; waves.length < WAVE_COUNT && attempt < WAVE_COUNT * 40; attempt++) {
    const position = (waves.length + random.next()) / WAVE_COUNT;
    const length = longest * (shortest / longest) ** position;
    const heading = ((swell.heading + swell.spread * random.range(-1, 1)) * Math.PI) / 180;
    const cyclesX = Math.round((Math.cos(heading) * swell.tile) / length);
    const cyclesZ = Math.round((Math.sin(heading) * swell.tile) / length);
    const key = `${cyclesX},${cyclesZ}`;
    if (used.has(key) || (cyclesX === 0 && cyclesZ === 0)) continue;
    used.add(key);
    const wavenumber = (Math.hypot(cyclesX, cyclesZ) * TAU) / swell.tile;
    const frequency = Math.sqrt(GRAVITY * wavenumber + CAPILLARITY * wavenumber ** 3);
    waves.push({ cyclesX, cyclesZ, wavenumber, frequency, phase: random.range(0, TAU) });
  }
  if (waves.length < WAVE_COUNT) throw new Error('水面 swell 的波长范围相对 tile 太窄，凑不出足够多的波');
  return waves;
}

/**
 * 打包给着色器：每列波 [x 圈数, z 圈数, 此刻的相位, 振幅]。
 * 各列波分到相同的坡度，合起来的均方根坡度等于 slope。相位在这里取模，时间再久精度也不掉。
 */
export function packWaves(waves: readonly Wave[], time: number, slope: number): Float32Array {
  const packed = new Float32Array(waves.length * 4);
  const share = slope * Math.sqrt(2 / waves.length);
  waves.forEach(({ cyclesX, cyclesZ, wavenumber, frequency, phase }, i) => {
    packed.set([cyclesX, cyclesZ, (phase - frequency * time) % TAU, share / wavenumber], i * 4);
  });
  return packed;
}
