import type { z } from 'zod';

export type Entity = number;

/** 组件类型。schema 既校验配置文件，也给出运行时数据的类型和默认值。 */
export interface ComponentType<T> {
  readonly name: string;
  readonly schema: z.ZodType<T>;
}

export function defineComponent<S extends z.ZodType>(name: string, schema: S): ComponentType<z.output<S>> {
  return { name, schema: schema as unknown as z.ZodType<z.output<S>> };
}

/** 只在运行时存在、不写进配置的组件。 */
export interface RuntimeComponent<T> {
  readonly name: string;
  /** 只用于类型推断，运行时不存在。 */
  readonly type?: T;
}

export function defineRuntimeComponent<T>(name: string): RuntimeComponent<T> {
  return { name };
}

type AnyComponent<T> = ComponentType<T> | RuntimeComponent<T>;
type ComponentData<C> =
  C extends ComponentType<infer T> ? T : C extends RuntimeComponent<infer T> ? T : never;

/** 实体和组件的存储。系统通过 query 遍历，不保存对组件的长期引用。 */
export class World {
  private readonly stores = new Map<string, Map<Entity, unknown>>();
  private readonly alive = new Set<Entity>();
  private nextEntity: Entity = 1;

  create(): Entity {
    const entity = this.nextEntity++;
    this.alive.add(entity);
    return entity;
  }

  destroy(entity: Entity): void {
    this.alive.delete(entity);
    for (const store of this.stores.values()) store.delete(entity);
  }

  get entities(): ReadonlySet<Entity> {
    return this.alive;
  }

  set<T>(entity: Entity, component: AnyComponent<T>, value: T): T {
    if (!this.alive.has(entity)) throw new Error(`实体 ${entity} 不存在`);
    this.store(component.name).set(entity, value);
    return value;
  }

  get<T>(entity: Entity, component: AnyComponent<T>): T | undefined {
    return this.stores.get(component.name)?.get(entity) as T | undefined;
  }

  /** 确定存在时用；没有就报错。 */
  require<T>(entity: Entity, component: AnyComponent<T>): T {
    const value = this.get(entity, component);
    if (value === undefined) throw new Error(`实体 ${entity} 没有组件 ${component.name}`);
    return value;
  }

  remove(entity: Entity, component: AnyComponent<unknown>): void {
    this.stores.get(component.name)?.delete(entity);
  }

  /** 遍历同时拥有这些组件的实体。把数量最少的组件写在最前面最快。 */
  *query<const C extends readonly AnyComponent<unknown>[]>(
    ...components: C
  ): Generator<[Entity, ...{ [K in keyof C]: ComponentData<C[K]> }]> {
    const stores = components.map(({ name }) => this.store(name));
    const [first, ...rest] = stores;
    for (const [entity, value] of first) {
      const values = [value];
      for (const store of rest) {
        const other = store.get(entity);
        if (other === undefined) break;
        values.push(other);
      }
      if (values.length === stores.length) {
        yield [entity, ...values] as unknown as [Entity, ...{ [K in keyof C]: ComponentData<C[K]> }];
      }
    }
  }

  /** 清空，实体编号从头数起。 */
  clear(): void {
    this.alive.clear();
    this.nextEntity = 1;
    for (const store of this.stores.values()) store.clear();
  }

  private store(name: string): Map<Entity, unknown> {
    let store = this.stores.get(name);
    if (!store) {
      store = new Map();
      this.stores.set(name, store);
    }
    return store;
  }
}
