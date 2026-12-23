import { GraphTexture, type GraphResource } from './resources.ts';

/** 编排所需的最少信息；与 WebGPU 无关，可以单独测。 */
export interface PassAccess {
  readonly name: string;
  readonly reads: ReadonlySet<GraphResource>;
  readonly writes: ReadonlySet<GraphResource>;
  /** 有图外效果（写持久缓冲、上屏），不能剔除。 */
  readonly hasSideEffect: boolean;
}

export interface Lifetime {
  readonly first: number;
  readonly last: number;
}

export interface Schedule<P extends PassAccess> {
  readonly passes: readonly P[];
  readonly lifetimes: ReadonlyMap<GraphResource, Lifetime>;
}

/** 去掉结果没人用的 pass，并算出每个临时资源从哪一步活到哪一步。执行顺序就是登记顺序。 */
export function schedule<P extends PassAccess>(passes: readonly P[]): Schedule<P> {
  const kept = cull(passes);
  const written = new Set<GraphResource>();
  const lifetimes = new Map<GraphResource, Lifetime>();
  kept.forEach((pass, index) => {
    for (const resource of pass.reads) {
      if (!isExternal(resource) && !written.has(resource)) {
        throw new Error(`pass「${pass.name}」读了 ${resource.name}，但这一帧还没有人写过它`);
      }
    }
    for (const resource of pass.writes) written.add(resource);
    for (const resource of [...pass.reads, ...pass.writes]) {
      lifetimes.set(resource, { first: lifetimes.get(resource)?.first ?? index, last: index });
    }
  });
  return { passes: kept, lifetimes };
}

function cull<P extends PassAccess>(passes: readonly P[]): P[] {
  const needed = new Set<GraphResource>();
  const kept: P[] = [];
  for (const pass of passes.toReversed()) {
    const writes = [...pass.writes];
    if (!pass.hasSideEffect && !writes.some((w) => isExternal(w) || needed.has(w))) continue;
    for (const resource of pass.reads) needed.add(resource);
    kept.push(pass);
  }
  return kept.reverse();
}

function isExternal(resource: GraphResource): boolean {
  return resource instanceof GraphTexture && resource.external;
}
