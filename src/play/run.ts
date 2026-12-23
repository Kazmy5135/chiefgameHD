import type { Entity, EntityInput, World } from '#engine';
import type { GameEvent } from '#game';
import type { GoodsConfig, LevelConfig } from './config/level.ts';
import type { HunterConfig } from './config/hunter.ts';
import type { ActionPlayer } from './hunter/actionPlayer.ts';
import type { Body } from './hunter/body.ts';
import type { Controls } from './hunter/intent.ts';
import type { Foes } from './scene/creatures.ts';
import type { Terrain } from './scene/terrain.ts';

/** 一局里各部分共用的东西。各部分只经过它打交道，不互相引用。 */
export interface Run {
  readonly world: World;
  readonly level: LevelConfig;
  readonly hunter: HunterConfig;
  readonly goods: GoodsConfig;
  readonly terrain: Terrain;
  readonly foes: Foes;
  readonly body: Body;
  readonly action: ActionPlayer;
  readonly controls: Controls;
  /** 人的实体；怪物眼里的编号。 */
  readonly entity: Entity;
  /** 画人的那个实体，肩、手的挂点在它的模型上。 */
  readonly figure: Entity;
  readonly targetId: string;
  /** 身子朝哪，弧度。 */
  facing: number;
  emit(event: GameEvent): void;
  /** 画面顿 seconds 秒，镜头推 kick 那么重。 */
  jolt(hitStop: number, kick: number): void;
  spawn(config: EntityInput, parent?: Entity): Entity;
  despawn(entity: Entity): void;
}
