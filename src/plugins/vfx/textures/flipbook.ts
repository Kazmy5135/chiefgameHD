import type { ContentLibrary } from '#engine';
import { z } from 'zod';

/** 与 shaders/looks/smoke.wgsl 的 MAX_FLIPBOOKS 一致。 */
export const MAX_FLIPBOOKS = 8;
/** 流动很平滑，运动矢量图每边只要受光图的四分之一。 */
export const MOTION_SHRINK = 4;

/**
 * 一套烟的序列图。贴图由 `node tools/vfx/bakeFlipbook.ts <名字>` 按 simulation 模拟、渲染出来，
 * 压成 BC7 放在 public/assets/vfx/<名字>_{light,motion}.ktx2。
 */
export const flipbookSchema = z.strictObject({
  columns: z.number().int().positive(),
  rows: z.number().int().positive(),
  /** 每格的像素；所有序列图的整图尺寸要一样，才能放进同一个贴图数组。 */
  cellSize: z.number().int().positive(),
  /** 贴图里 1 代表相邻两帧之间移动了格子宽度的多少。 */
  motionScale: z.number().positive(),
  simulation: z.strictObject({
    seed: z.number().int(),
    /** 模拟网格每边的格数。 */
    resolution: z.number().int().min(16).max(192),
    /** 总时长，秒（汽团自己的时间，和粒子寿命无关）。 */
    duration: z.number().positive(),
    /** 起始形状由几个小球拼成，各球的半径和散开的范围，以格子宽度为 1。 */
    lobes: z.number().int().positive(),
    lobeRadius: z.tuple([z.number(), z.number()]),
    spread: z.number().min(0),
    /** 起初翻卷的速度和持续的浮力，格宽/秒。 */
    swirl: z.number().min(0),
    /** 初始翻卷有多碎：格子宽度里有几个涡。 */
    swirlFrequency: z.number().positive(),
    buoyancy: z.number().min(0),
    /** 补回被数值耗散抹掉的小涡。 */
    vorticity: z.number().min(0),
    /** 密度每秒消散的比例。 */
    dissipation: z.number().min(0),
    /** 比网格更细的絮：跟着流动走的噪声，把边缘咬碎多少。 */
    detail: z.number().min(0).max(1),
    /** 正中的光学厚度。 */
    opticalDepth: z.number().positive(),
  }),
});

export interface Flipbook extends z.output<typeof flipbookSchema> {
  /** content/ 下的路径，外观配置里这样引用它。 */
  readonly path: string;
}

export function loadFlipbooks(content: ContentLibrary): Flipbook[] {
  const books = content
    .list('effects/flipbooks/')
    .map((path) => ({ path, ...content.load(path, flipbookSchema) }));
  if (books.length > MAX_FLIPBOOKS) throw new Error(`序列图最多 ${MAX_FLIPBOOKS} 套，现在有 ${books.length}`);
  return books;
}

/**
 * light：两层，依次是从右、上、后和从左、下、前打光的亮度，都带不透明度。
 * motion：到下一帧的位移。与 shaders/looks/smoke.wgsl 对应。
 */
export type FlipbookImage = 'light' | 'motion';

/** public/assets/ 下的目录。 */
export const FLIPBOOK_DIRECTORY = 'vfx';

export function flipbookImagePath(path: string, image: FlipbookImage): string {
  return `${FLIPBOOK_DIRECTORY}/${path.split('/').at(-1)}_${image}.ktx2`;
}

/** 每格缩到 16 像素为止，再小就看不出形状了。 */
export function flipbookMips(cellSize: number): number {
  return 1 + Math.floor(Math.log2(cellSize / 16));
}

/** 着色器里的 FlipbookTable。 */
export function flipbookTable(books: readonly Flipbook[]): Float32Array {
  const table = new Float32Array(MAX_FLIPBOOKS * 4);
  books.forEach(({ columns, rows, motionScale }, i) => table.set([columns, rows, motionScale, 0], i * 4));
  return table;
}
