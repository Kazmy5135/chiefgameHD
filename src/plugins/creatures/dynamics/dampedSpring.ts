export interface Damped {
  /** 赫兹。 */
  readonly frequency: number;
  /** 1 不过冲，小于 1 会晃几下。 */
  readonly damping: number;
}

/**
 * 弹簧把 value 拉向 goal，走 dt 秒以后的值和速度。用的是解出来的式子，
 * 不是一小步一小步累加，所以步子多大都不会越晃越高，走得稀和走得密结果也一样。
 */
export function springTo(
  goal: number,
  { value, velocity }: { readonly value: number; readonly velocity: number },
  { frequency, damping }: Damped,
  dt: number,
): { value: number; velocity: number } {
  const omega = 2 * Math.PI * frequency;
  const decay = damping * omega;
  const offset = value - goal;
  const [wave, slope] = wavesOf(omega * omega - decay * decay, dt);
  const keep = Math.exp(-decay * dt);
  return {
    value: goal + keep * (offset * wave + (velocity + decay * offset) * slope),
    velocity: keep * (velocity * wave - (decay * velocity + omega * omega * offset) * slope),
  };
}

/** 频率平方是正的来回晃，是负的（阻尼过大）只会慢慢靠过去，是零正好在两者之间。 */
function wavesOf(squared: number, dt: number): readonly [wave: number, slope: number] {
  const rate = Math.sqrt(Math.abs(squared));
  if (rate * dt < 1e-4) return [1, dt];
  if (squared > 0) return [Math.cos(rate * dt), Math.sin(rate * dt) / rate];
  return [Math.cosh(rate * dt), Math.sinh(rate * dt) / rate];
}
