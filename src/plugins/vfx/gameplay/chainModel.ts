import { GeometryBuilder, singleNodeModel, type ModelGenerator } from '#engine';
import { z } from 'zod';

type SurfacePoint = Parameters<GeometryBuilder['vertex']>[0];

const TAU = Math.PI * 2;
/** 一环绕一圈分几段，铁条绕一圈分几段。 */
const AROUND_LINK = 16;
const AROUND_WIRE = 7;

const params = z.strictObject({
  /** 这一截有几环。 */
  links: z.number().int().positive(),
  /** 相邻两环中心的距离，米。 */
  pitch: z.number().positive(),
  /** 铁条半径，米。 */
  wire: z.number().positive(),
  /** 环的外宽，米。 */
  width: z.number().positive(),
});

/** 一截铁链，从原点沿 +Y 往上，一环一环错开 90 度；首尾相接就是任意长。 */
export const chainGenerator: ModelGenerator<typeof params> = {
  params,
  build: (shape) => {
    const builder = new GeometryBuilder();
    for (let i = 0; i < shape.links; i++) {
      const isTurned = i % 2 === 1;
      builder.grid(AROUND_LINK, AROUND_WIRE, (u, v) =>
        lift(linkSurface(shape, u, v), (i + 0.5) * shape.pitch, isTurned),
      );
    }
    return singleNodeModel('hook_chain', [builder.build()]);
  },
};

/** 环是跑道形：两头半圆，中间直的。u 绕环一圈，v 绕铁条一圈。 */
function linkSurface({ pitch, wire, width }: z.output<typeof params>, u: number, v: number): SurfacePoint {
  const [angle, around] = [u * TAU, v * TAU];
  const bend = width / 2 - wire;
  // 内长正好是一个节距，下一环的铁条才嵌得进来
  const straight = pitch / 2 + wire - bend;
  const [x, y] = [Math.cos(angle), Math.sin(angle)];
  const [out, side] = [Math.cos(around), Math.sin(around)];
  return {
    position: [
      x * (bend + wire * out),
      y * (bend + wire * out) + (u < 0.5 ? straight : -straight),
      wire * side,
    ],
    normal: [x * out, y * out, side],
    uv: [u * TAU * bend, v * TAU * wire],
  };
}

function lift({ position, normal, uv }: SurfacePoint, height: number, isTurned: boolean): SurfacePoint {
  const turn = ([x, y, z]: SurfacePoint['position']): SurfacePoint['position'] =>
    isTurned ? [z, y, -x] : [x, y, z];
  const [x, y, z] = turn(position);
  return { position: [x, y + height, z], normal: turn(normal), uv };
}
