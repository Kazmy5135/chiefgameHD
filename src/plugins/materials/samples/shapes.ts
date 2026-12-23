import { GeometryBuilder, type MeshPrimitive } from '#engine';
import { clamp, paintMasks } from './masks.ts';
import { addRoundedBox, boxCurvature, type RoundedBox } from './roundedBox.ts';

const TAU = Math.PI * 2;
const BALL_RADIUS = 0.24;
const BEVEL = 0.01;

/** 台座在下，台身压在上面，台身前面有两根筋条。 */
const BASE: RoundedBox = { center: [0, 0.06, 0], size: [0.46, 0.12, 0.46], radius: BEVEL };
const BODY: RoundedBox = { center: [0, 0.24, 0], size: [0.28, 0.28, 0.28], radius: BEVEL };
const RIBS: readonly RoundedBox[] = [-0.07, 0.07].map((x) => ({
  center: [x, 0.225, 0.14],
  size: [0.03, 0.23, 0.04],
  radius: 0.007,
}));
const RIVET_RADIUS = 0.018;
const RIVETS = [-1, 1].flatMap((x) => [-1, 0, 1].map((z) => [x * 0.185, z * 0.185] as const));

/** 一个球，花纹在大弧面上的样子。 */
export function ball(material = 'default'): MeshPrimitive[] {
  const builder = new GeometryBuilder();
  addSphere(builder, [0, BALL_RADIUS, 0], BALL_RADIUS, 1);
  return [
    paintMasks(builder.build(material), ([, y]) => ({
      curvature: 1 / BALL_RADIUS,
      openness: clamp(0.45 + (y / BALL_RADIUS) * 0.7, 0, 1),
    })),
  ];
}

/** 带棱角的件：倒角、凹缝、铆钉、筋条，边角磨亮和凹处积灰都看得见。 */
export function block(): MeshPrimitive[] {
  const plates = new GeometryBuilder();
  addRoundedBox(plates, BASE);
  addRoundedBox(plates, BODY);
  const ribs = new GeometryBuilder();
  for (const rib of RIBS) addRoundedBox(ribs, rib);
  const rivets = new GeometryBuilder();
  for (const [x, z] of RIVETS) addSphere(rivets, [x, BASE.size[1], z], RIVET_RADIUS, 0.5);

  const seam = BASE.size[1];
  const bodyHalf = BODY.size[0] / 2;
  const seamDistance = (x: number, y: number, z: number): number =>
    Math.hypot(Math.max(0, Math.abs(x) - bodyHalf, Math.abs(z) - bodyHalf), y - seam);
  const crowding = (distance: number): number => Math.exp(-distance / 0.05);

  return [
    paintMasks(plates.build(), ([x, y, z], normal) => {
      const distance = seamDistance(x, y, z);
      const onTop = Math.abs(y - seam) < 1e-3;
      const rivetDistance = Math.min(...RIVETS.map(([rx, rz]) => Math.hypot(x - rx, z - rz)));
      return {
        curvature: boxCurvature(normal, BEVEL) - (distance < 0.012 ? 45 : 0),
        openness: (1 - 0.55 * crowding(distance)) * (1 - 0.4 * crowding(y)),
        near: onTop ? clamp(1 - (rivetDistance - RIVET_RADIUS) / (1.5 * RIVET_RADIUS), 0, 1) : 0,
      };
    }),
    paintMasks(ribs.build(), ([, y], normal) => ({
      curvature: boxCurvature(normal, RIBS[0].radius),
      openness: 1 - 0.5 * crowding(y - seam),
      part: 0.8,
    })),
    paintMasks(rivets.build(), ([, y]) => ({
      curvature: 1 / RIVET_RADIUS,
      openness: clamp(0.5 + (y - seam) / RIVET_RADIUS, 0, 1),
      near: 0.5,
    })),
  ];
}

/** 眼珠：UV 从正前方投影，虹膜外沿正好是半径 0.5。 */
export function eyeball(radius = BALL_RADIUS, material = 'default'): MeshPrimitive[] {
  const iris = radius * 0.72;
  const builder = new GeometryBuilder();
  addSphere(builder, [0, 0, 0], radius, 1, ([x, y]) => [0.5 + x / (2 * iris), 0.5 - y / (2 * iris)]);
  return [builder.build(material)];
}

/** 观察窗：铁圈、鼓起的玻璃，后面一只真的眼珠。 */
export function porthole(): MeshPrimitive[] {
  const radius = 0.2;
  const rim = new GeometryBuilder();
  const tube = 0.03;
  rim.grid(64, 20, (u, v) => {
    const [around, section] = [u * TAU, v * TAU];
    const normal = [
      Math.cos(around) * Math.cos(section),
      Math.sin(around) * Math.cos(section),
      Math.sin(section),
    ] as const;
    return {
      position: [
        Math.cos(around) * radius + normal[0] * tube,
        Math.sin(around) * radius + normal[1] * tube,
        normal[2] * tube,
      ],
      normal,
      uv: [u * TAU * radius, v * TAU * tube],
    };
  });
  const pane = new GeometryBuilder();
  const bulge = 0.035;
  pane.grid(64, 14, (u, v) => {
    const [around, distance] = [u * TAU, (1 - v) * radius];
    const [x, y] = [Math.cos(around) * distance, Math.sin(around) * distance];
    const slope = (2 * bulge) / radius ** 2;
    const length = Math.hypot(x * slope, y * slope, 1);
    return {
      position: [x, y, bulge * (1 - (distance / radius) ** 2)],
      normal: [(x * slope) / length, (y * slope) / length, 1 / length],
      uv: [x, -y],
    };
  });
  return [
    paintMasks(rim.build('frame'), () => ({ curvature: 1 / (2 * tube) })),
    paintMasks(pane.build(), ([x, y]) => ({ near: clamp(1 - (radius - Math.hypot(x, y)) / 0.04, 0, 1) })),
  ];
}

/** 灯火：U 绕一圈，V 从火根到火尖。 */
export function flame(): MeshPrimitive[] {
  const [height, width] = [0.22, 0.045];
  const radiusAt = (v: number): number => width * Math.sin(Math.PI * v ** 0.6) ** 0.8;
  const builder = new GeometryBuilder();
  builder.grid(24, 32, (u, v) => {
    const angle = u * TAU;
    const rise = (radiusAt(Math.min(1, v + 1e-3)) - radiusAt(Math.max(0, v - 1e-3))) / (2e-3 * height);
    const length = Math.hypot(1, rise);
    return {
      position: [Math.sin(angle) * radiusAt(v), v * height, Math.cos(angle) * radiusAt(v)],
      normal: [Math.sin(angle) / length, -rise / length, Math.cos(angle) / length],
      uv: [u, v],
    };
  });
  return [builder.build()];
}

/** 盘起来的绳子：U = 长度 ÷ 周长，V 绕一圈正好 0 到 1。 */
export function ropeCoil(): MeshPrimitive[] {
  const [coil, radius, turns] = [0.17, 0.026, 4];
  const builder = new GeometryBuilder();
  builder.grid(turns * 72, 16, (u, v) => {
    const [around, section] = [u * turns * TAU, v * TAU];
    const outward = Math.cos(section);
    const normal = [Math.sin(around) * outward, Math.sin(section), Math.cos(around) * outward] as const;
    const reach = coil + 0.012 * Math.sin(around * 0.77);
    return {
      position: [
        Math.sin(around) * reach + normal[0] * radius,
        radius + u * turns * radius * 1.9 + normal[1] * radius,
        Math.cos(around) * reach + normal[2] * radius,
      ],
      normal,
      uv: [(u * turns * TAU * coil) / (TAU * radius), v],
    };
  });
  return [
    paintMasks(builder.build(), ([x, , z], normal) => ({
      curvature: 1 / (2 * radius),
      openness: normal[0] * x + normal[2] * z > 0 ? 1 - 0.5 * Math.abs(normal[1]) : 0.4,
    })),
  ];
}

/** 一簇草：每片叶子是一条弯下来的窄面片，U 从根到尖。 */
export function tuft(): MeshPrimitive[] {
  const blades = 22;
  return Array.from({ length: blades }, (_, index) => {
    const random = (salt: number): number => ((index + 1) * salt) % 1;
    const [heading, lean] = [random(0.618) * TAU, 0.15 + 0.5 * random(0.414)];
    const [length, width] = [0.28 + 0.22 * random(0.732), 0.006 + 0.004 * random(0.236)];
    const [outX, outZ] = [Math.sin(heading), Math.cos(heading)];
    const builder = new GeometryBuilder();
    builder.grid(1, 10, (across, along) => {
      const tilt = lean * (0.4 + 1.6 * along);
      const reach = 0.03 + length * along * Math.sin(tilt * 0.6);
      const side = (0.5 - across) * 2 * width * (1 - 0.95 * along ** 3);
      return {
        position: [
          outX * reach + outZ * side,
          length * along * Math.cos(tilt * 0.6),
          outZ * reach - outX * side,
        ],
        normal: [-outX * Math.cos(tilt), Math.sin(tilt), -outZ * Math.cos(tilt)],
        uv: [along * length, across * 2 * width],
      };
    });
    return paintMasks(builder.build(), ([, y]) => ({
      openness: clamp(0.4 + (y / length) * 1.2, 0, 1),
      part: clamp(y / (length * Math.cos(lean)), 0, 1),
      near: random(0.854),
    }));
  });
}

/** 从南极到北极；portion = 0.5 时只要上半个。 */
function addSphere(
  builder: GeometryBuilder,
  center: readonly [number, number, number],
  radius: number,
  portion: number,
  project?: (offset: readonly [number, number, number]) => [number, number],
): void {
  const detail = radius > 0.1 ? 64 : 12;
  builder.grid(detail, Math.ceil(detail * portion * 0.5), (u, v) => {
    const [around, polar] = [u * TAU, Math.PI * (1 - portion * (1 - v))];
    const normal = [
      Math.sin(around) * Math.sin(polar),
      -Math.cos(polar),
      Math.cos(around) * Math.sin(polar),
    ] as const;
    const offset = [normal[0] * radius, normal[1] * radius, normal[2] * radius] as const;
    return {
      position: [center[0] + offset[0], center[1] + offset[1], center[2] + offset[2]],
      normal,
      uv: project?.(offset) ?? [u * TAU * radius, -polar * radius],
    };
  });
}
