import { z } from 'zod';
import type { ModelAsset } from './model.ts';

/** 程序化模型：校验参数、生成网格。同样的参数必须生成同样的结果。 */
export interface ModelGenerator<S extends z.ZodType = z.ZodType> {
  readonly params: S;
  build(params: z.output<S>): ModelAsset;
}

export class ModelGenerators {
  private readonly generators = new Map<string, ModelGenerator>();

  register<S extends z.ZodType>(name: string, generator: ModelGenerator<S>): void {
    if (this.generators.has(name)) throw new Error(`模型生成器 ${name} 重复登记`);
    this.generators.set(name, generator as unknown as ModelGenerator);
  }

  build(name: string, params: unknown): ModelAsset {
    const generator = this.generators.get(name);
    if (!generator)
      throw new Error(`没有模型生成器 ${name}，已有：${[...this.generators.keys()].join('、')}`);
    const parsed = generator.params.safeParse(params);
    if (!parsed.success) throw new Error(`生成器 ${name} 的参数有问题\n${z.prettifyError(parsed.error)}`);
    return generator.build(parsed.data);
  }
}
