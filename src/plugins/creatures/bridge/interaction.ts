import type { Entity, World } from '#engine';
import type { HitOutcome, IncomingHit } from '../combat/vitals.ts';
import { Body, type CreatureReport, Herd } from './components.ts';

/**
 * 打它一下。行为会收到 `hit`、`hit:<种类>`、`hit:<种类>:<部位>`；部位由命中点决定。
 * 场景里的柱子、阀门、排水轮也走这里，种类写 `crash`、`valve`、`drain`。
 */
export function hitCreature(world: World, entity: Entity, hit: IncomingHit): HitOutcome {
  return world.require(entity, Body).creature.receive(hit);
}

/** 告诉它一件不算挨打的事，如旧王被船拖动的 `dragged`。 */
export function signalCreature(world: World, entity: Entity, signal: string): void {
  world.require(entity, Body).creature.notify(signal);
}

/** 哪些实体是怪。 */
export function listCreatures(world: World): Entity[] {
  return [...world.query(Body)].map(([entity]) => entity);
}

/** since（模拟时间，秒）以后发生的事：打中谁、脚落在哪、动作信号、换状态。只留最近一秒，要每帧来取。 */
export function creatureReports(world: World, since: number): CreatureReport[] {
  return [...world.query(Herd)].flatMap(([, { reports }]) => reports.filter(({ time }) => time > since));
}
