import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '#engine';
import { Name } from '../../src/engine/scene/components.ts';
import { Body, Encounter } from '../../src/plugins/creatures/bridge/components.ts';
import { creatureReports, endEncounter, startEncounter } from '../../src/plugins/creatures/index.ts';
import type { Vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { isCreature, SceneWorld } from '../../tools/creatures/sceneWorld.ts';

const DEMO = 'encounters/scald_eaves';
const GATE: Vec3 = [5.6, 0.5, 22];

/** 换上这一局的怪；第一步造出来，模型好了，第二步进场。 */
function deal(scene: SceneWorld): void {
  startEncounter(scene.world, DEMO);
  scene.step();
  scene.step();
}

function enter(position: Vec3, weather = 16): { scene: SceneWorld; hunter: Float32Array } {
  const scene = new SceneWorld('scald_eaves', weather, (all) => all.filter((entity) => !isCreature(entity)));
  const hunter = scene.addHunter(position);
  deal(scene);
  return { scene, hunter };
}

const named = (scene: SceneWorld): string[] => [...scene.world.query(Name, Body)].map(([, name]) => name);

describe('demo 的怪', () => {
  it('每只都有地方待；重来一遍还是这些，不多不少', () => {
    const { scene } = enter(GATE);
    const cast = named(scene);
    expect(cast).toContain('crab_first');
    expect(new Set(cast).size).toBe(cast.length);
    const before = new Set([...scene.world.query(Body)].map(([entity]) => entity));
    deal(scene);
    expect(named(scene).toSorted()).toEqual(cast.toSorted());
    expect([...scene.world.query(Body)].some(([entity]) => before.has(entity))).toBe(false);
    endEncounter(scene.world);
    expect([...scene.world.query(Encounter)]).toEqual([]);
  });

  it('站在闸门棚里没人来打', () => {
    const { scene } = enter(GATE);
    for (let i = 0; i < 12 / FIXED_STEP; i++) {
      scene.step();
      expect(creatureReports(scene.world, scene.time - FIXED_STEP).filter(isStrike)).toEqual([]);
    }
  });

  it('走到第一只沸蟹跟前，下雨之前它就动手', () => {
    const { scene } = enter([4.6, 0.5, 9]);
    const struck = new Set<string>();
    while (scene.time < 60 && struck.size === 0) {
      scene.step();
      for (const { entity } of creatureReports(scene.world, scene.time - FIXED_STEP).filter(isStrike))
        struck.add(scene.world.require(entity, Name));
    }
    expect([...struck]).toEqual(['crab_first']);
  });

  it('下雨躲进腌肉棚，挂在梁上的灯会动手', () => {
    const { scene } = enter([14.6, 0.5, -8.4], 62);
    const struck = new Set<string>();
    for (let i = 0; i < 25 / FIXED_STEP; i++) {
      scene.step();
      for (const { entity } of creatureReports(scene.world, scene.time - FIXED_STEP).filter(isStrike))
        struck.add(scene.world.require(entity, Name));
    }
    expect([...struck]).toContain('lamp_shed');
  });
});

const isStrike = ({ event }: { event: { type: string } }): boolean => event.type === 'strike';
