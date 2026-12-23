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
  /** 归还数据占的显存。组件被移走后由 World.releaseRemoved 调。 */
  release?(value: T): void;
}

export function defineRuntimeComponent<T>(name: string, release?: (value: T) => void): RuntimeComponent<T> {
  return { name, release };
}

type AnyComponent<T> = ComponentType<T> | RuntimeComponent<T>;
type ComponentData<C> =
  C extends ComponentType<infer T> ? T : C extends RuntimeComponent<infer T> ? T : never;

interface Store {
  readonly component: AnyComponent<unknown>;
  readonly values: Map<Entity, unknown>;
}

/** 实体和组件的存储。系统通过 query 遍历，不保存对组件的长期引用。 */
export class World {
  private readonly stores = new Map<string, Store>();
  private removed: (() => void)[] = [];
  private readonly alive = new Set<Entity>();
  private nextEntity: Entity = 1;

  create(): Entity {
    const entity = this.nextEntity++;
    this.alive.add(entity);
    return entity;
  }

  destroy(entity: Entity): void {
    this.alive.delete(entity);
    for (const store of this.stores.values()) this.drop(store, entity);
  }

  get entities(): ReadonlySet<Entity> {
    return this.alive;
  }

  set<T>(entity: Entity, component: AnyComponent<T>, value: T): T {
    if (!this.alive.has(entity)) throw new Error(`实体 ${entity} 不存在`);
    this.store(component).values.set(entity, value);
    return value;
  }

  get<T>(entity: Entity, component: AnyComponent<T>): T | undefined {
    return this.stores.get(component.name)?.values.get(entity) as T | undefined;
  }

  /** 确定存在时用；没有就报错。 */
  require<T>(entity: Entity, component: AnyComponent<T>): T {
    const value = this.get(entity, component);
    if (value === undefined) throw new Error(`实体 ${entity} 没有组件 ${component.name}`);
    return value;
  }

  remove(entity: Entity, component: AnyComponent<unknown>): void {
    const store = this.stores.get(component.name);
    if (store) this.drop(store, entity);
  }

  /** 遍历同时拥有这些组件的实体。把数量最少的组件写在最前面最快。 */
  *query<const C extends readonly AnyComponent<unknown>[]>(
    ...components: C
  ): Generator<[Entity, ...{ [K in keyof C]: ComponentData<C[K]> }]> {
    const stores = components.map((component) => this.store(component).values);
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
    for (const store of this.stores.values()) {
      for (const entity of store.values.keys()) this.drop(store, entity);
    }
  }

  /**
   * 归还移走的组件占的显存。实体随时会被移走，点一下按钮就行，而那时可能有一帧录好了还没交给显卡；
   * 所以攒着，由引擎在两帧之间调。
   */
  releaseRemoved(): void {
    for (const release of this.removed) release();
    this.removed = [];
  }

  private drop({ component, values }: Store, entity: Entity): void {
    const value = values.get(entity);
    if ('release' in component && value !== undefined) this.removed.push(() => component.release?.(value));
    values.delete(entity);
  }

  private store(component: AnyComponent<unknown>): Store {
    let store = this.stores.get(component.name);
    if (!store) {
      store = { component, values: new Map() };
      this.stores.set(component.name, store);
    }
    return store;
  }
}
