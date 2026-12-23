import { z } from 'zod';

/** 按名字登记的一类小部件：条件或活动。配置里写 `{ "名字": 参数 }`。 */
export interface PartType<T> {
  readonly params: z.ZodType;
  readonly create: (params: never) => T;
}

/** 让 create 的参数类型跟着 params 走。 */
export function part<S extends z.ZodType, T>(params: S, create: (params: z.output<S>) => T): PartType<T> {
  return { params, create };
}

export function build<T>(registry: Readonly<Record<string, PartType<T>>>, name: string, params: unknown): T {
  const type = registry[name];
  if (!type) throw new Error(`没有 ${name}，已有：${Object.keys(registry).join('、')}`);
  const parsed = type.params.safeParse(params);
  if (!parsed.success) throw new Error(`${name} 的参数有问题\n${z.prettifyError(parsed.error)}`);
  return type.create(parsed.data as never);
}
