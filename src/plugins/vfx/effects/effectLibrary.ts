import type { ContentLibrary } from '#engine';
import type { z } from 'zod';
import type { Flipbook } from '../textures/flipbook.ts';
import { layerLayout, writeLayer, type ResolvedLayer } from './layerRecord.ts';
import { appearanceSchema } from './appearanceSchema.ts';
import type { EffectLight } from './lightSchema.ts';
import { effectSchema, emissionSchema, motionSchema } from './schema.ts';
import { scaleLayer, scaleLight } from './variant.ts';

export interface EffectLayer extends ResolvedLayer {
  /** 在显存 layers 数组里的下标。 */
  readonly index: number;
}

interface ResolvedEffect {
  readonly layers: readonly ResolvedLayer[];
  readonly lights: readonly EffectLight[];
}

export interface Effect extends ResolvedEffect {
  readonly layers: readonly EffectLayer[];
}

/** 灯按指数暗下去，过几个 fall 就看不见了。 */
const FADED = 4;
/** 多留一两帧，最后一批才来得及喷，秒。 */
const SETTLING = 0.1;

/** content/effects/ 下的全部特效。启动时一次读完并校验，写错了马上知道，不用等它出场。 */
export class EffectLibrary {
  readonly layers: readonly EffectLayer[];
  private readonly effects = new Map<string, Effect>();

  constructor(content: ContentLibrary) {
    const layers: EffectLayer[] = [];
    for (const path of content.list('effects/').filter(isEffectPath)) {
      const { layers: parts, lights } = resolveEffect(content, path);
      const indexed = parts.map((part, i) => ({ ...part, index: layers.length + i }));
      layers.push(...indexed);
      this.effects.set(path, { layers: indexed, lights });
    }
    this.layers = layers;
  }

  effect(path: string): Effect {
    const effect = this.effects.get(path);
    if (!effect)
      throw new Error(`没有特效 content/${path}.json，现有：${[...this.effects.keys()].join('、')}`);
    return effect;
  }

  /** 放一次要多少秒：最后一个粒子喷出来、灯灭了为止。一直喷的没有尽头。 */
  playTime(path: string): number {
    const { layers, lights } = this.effect(path);
    const ends = [
      ...layers.flatMap(({ emission: { rate, duration = Infinity, bursts } }) => [
        rate > 0 ? duration : 0,
        ...bursts.map(({ time }) => time),
      ]),
      ...lights.map(({ duration = Infinity, fall }) => duration + fall * FADED),
    ];
    return Math.max(0, ...ends) + SETTLING;
  }

  /** 全部层的参数，运行中不变。 */
  createBuffer(device: GPUDevice, flipbooks: readonly Flipbook[]): GPUBuffer {
    const data = new ArrayBuffer(Math.max(1, this.layers.length) * layerLayout.stride);
    const flipbookIndex = (name: string): number => {
      const index = flipbooks.findIndex((book) => book.path === name);
      if (index < 0) throw new Error(`没有序列图 content/${name}.json`);
      return index;
    };
    for (const layer of this.layers) writeLayer(data, layer.index, layer, flipbookIndex);
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const buffer = device.createBuffer({ label: 'vfx.layers', size: data.byteLength, usage });
    device.queue.writeBuffer(buffer, 0, data);
    return buffer;
  }
}

/** effects/ 根下的是特效；子目录里是共用的部件。 */
function isEffectPath(path: string): boolean {
  return path.split('/').length === 2;
}

/** 引用、变体都展开。变体照着的特效自己也可以是变体。 */
function resolveEffect(content: ContentLibrary, path: string): ResolvedEffect {
  const { variantOf, layers, lights } = content.load(path, effectSchema);
  const base = variantOf && resolveEffect(content, variantOf.effect);
  const inherited = base?.layers.map((layer) => scaleLayer(layer, variantOf!)) ?? [];
  const own = layers.map((layer) => ({
    name: layer.name,
    emission: resolve(content, layer.emission, emissionSchema),
    motion: resolve(content, layer.motion, motionSchema),
    appearance: resolve(content, layer.appearance, appearanceSchema),
  }));
  return {
    layers: [...inherited, ...own].map((layer) => ({
      ...layer,
      name: `${path}.${layer.name.split('.').at(-1)}`,
    })),
    lights: [...(base?.lights.map((light) => scaleLight(light, variantOf!)) ?? []), ...lights],
  };
}

function resolve<S extends z.ZodType>(
  content: ContentLibrary,
  value: string | z.output<S>,
  schema: S,
): z.output<S> {
  return typeof value === 'string' ? content.load(value, schema) : value;
}
