import * as THREE from 'three';
import { round } from './entities.ts';
import type { Layout, LayoutCamera } from './source.ts';

/**
 * 每张场景效果图用哪个机位、画的是一轮天气的第几秒。灰模脚本里没有天气时刻，照 DESIGN 3.1 定。
 * 炉筒里比外面暗得多，曝光抬 4 档，和 prefabs/scald/belly 的 ExposureZone 一致。
 */
const CONCEPTS = [
  { shot: '01_dry', label: '大穹顶', concept: '01.jpg', camera: '1', weatherTime: 18 },
  { shot: '02_rain', label: '黑雨', concept: '02.jpg', camera: '1', weatherTime: 76 },
  { shot: '03_belly', label: '锅炉肚子', concept: '03.jpg', camera: '3', weatherTime: 30, exposureOffset: 4 },
  { shot: '04_bridge', label: '旧王桥拱', concept: '04.jpg', camera: '4', weatherTime: 40 },
  { shot: '05_aerial', label: '鸟瞰', concept: '05.jpg', camera: '5', weatherTime: 48 },
] as const;

const CONCEPT_SIZE = [2720, 1530] as const;

interface ColorSample {
  readonly label: string;
  readonly uv: readonly number[];
  readonly color: string;
}

/** 机位配置：相机来自 layout.js，颜色取样点来自 notes.md。 */
export function buildCameras({ cameras, table }: Layout, notes: string): object {
  const shots = CONCEPTS.map(({ shot, label, concept, camera, ...moment }) => {
    const { pos, look, fov, local } = cameras[camera];
    const toWorld = localToWorld(table, local);
    const point = (value: LayoutCamera['pos']): number[] =>
      new THREE.Vector3(...value).applyMatrix4(toWorld).toArray().map(round);
    const samples = parseSamples(notes, concept.slice(0, 2));
    return [
      shot,
      { label, position: point(pos), target: point(look), fovY: fov, ...moment, concept, samples },
    ];
  });
  return { default: CONCEPTS[0].shot, shots: Object.fromEntries(shots) };
}

function localToWorld(table: Layout['table'], part: string | undefined): THREE.Matrix4 {
  if (part === undefined) return new THREE.Matrix4();
  const { x, z, ry } = table[part] as { x: number; z: number; ry: number };
  return new THREE.Matrix4().makeRotationY(ry).setPosition(x, 0, z);
}

/** 从「### 01 …」一节的表格里取「部位 | `#颜色` | x, y」。 */
export function parseSamples(notes: string, section: string): ColorSample[] {
  const text = notes.split(/^### /m).find((part) => part.startsWith(`${section} `));
  if (!text) throw new Error(`notes.md 里没有第 ${section} 节`);
  const rows = text.matchAll(/^\| (.+?) \| `(#[0-9A-Fa-f]{6})` \| (\d+), (\d+) \|/gm);
  return [...rows].map(([, label, color, x, y]) => ({
    label,
    uv: [round(Number(x) / CONCEPT_SIZE[0]), round(Number(y) / CONCEPT_SIZE[1])],
    color,
  }));
}
