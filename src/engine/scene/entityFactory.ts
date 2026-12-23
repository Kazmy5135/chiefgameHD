import { z } from 'zod';
import type { ContentLibrary } from '../content/contentLibrary.ts';
import type { ComponentType, Entity, World } from '../ecs/world.ts';
import { createWorldMatrix, Name, Parent, Transform, WorldMatrix } from './components.ts';
import { entityConfig, type EntityConfig } from './sceneConfig.ts';

/** 按配置造实体，展开预制体。 */
export class EntityFactory {
  private readonly world: World;
  private readonly content: ContentLibrary;
  private readonly components = new Map<string, ComponentType<unknown>>();

  constructor(world: World, content: ContentLibrary) {
    this.world = world;
    this.content = content;
  }

  registerComponent(component: ComponentType<unknown>): void {
    if (this.components.has(component.name)) throw new Error(`组件 ${component.name} 重复登记`);
    this.components.set(component.name, component);
  }

  spawn(config: EntityConfig, parent?: Entity): Entity {
    const resolved = this.resolvePrefab(config);
    const entity = this.world.create();
    const label = resolved.name ?? resolved.prefab ?? `实体 ${entity}`;
    this.world.set(entity, Name, label);
    this.world.set(entity, WorldMatrix, createWorldMatrix());
    if (parent !== undefined) this.world.set(entity, Parent, parent);

    for (const [name, data] of Object.entries({ [Transform.name]: {}, ...resolved.components })) {
      const component = this.components.get(name);
      if (!component)
        throw new Error(`${label}：没有组件 ${name}，已有：${[...this.components.keys()].join('、')}`);
      const parsed = component.schema.safeParse(data);
      if (!parsed.success) throw new Error(`${label} 的 ${name} 有问题\n${z.prettifyError(parsed.error)}`);
      this.world.set(entity, component, parsed.data);
    }
    for (const child of resolved.children) this.spawn(child, entity);
    return entity;
  }

  /** 连同子实体一起销毁。 */
  despawn(entity: Entity): void {
    for (const [child, parent] of [...this.world.query(Parent)]) if (parent === entity) this.despawn(child);
    this.world.destroy(entity);
  }

  /** 预制体可以再引用预制体；外层写的字段优先。 */
  private resolvePrefab(config: EntityConfig): EntityConfig {
    if (config.prefab === undefined) return config;
    const base = this.resolvePrefab(this.content.load(config.prefab, entityConfig));
    const components = { ...base.components };
    for (const [name, data] of Object.entries(config.components)) {
      components[name] = { ...components[name], ...data };
    }
    return {
      name: config.name,
      prefab: config.prefab,
      components,
      children: [...base.children, ...config.children],
    };
  }
}
