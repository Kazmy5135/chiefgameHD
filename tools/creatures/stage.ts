import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { ContentLibrary, FIXED_STEP, type ModelAsset, Random } from '#engine';
import { blockoutSchema } from '../../src/plugins/creatures/blockout/blockoutSchema.ts';
import { buildBlockout } from '../../src/plugins/creatures/blockout/buildBlockout.ts';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { type CreatureDefinition, loadDefinition } from '../../src/plugins/creatures/creature/definition.ts';
import { FLAT_GROUND, type Ground } from '../../src/plugins/creatures/creature/ground.ts';
import {
  type CreatureEvent,
  CreatureSimulation,
  type SpawnOptions,
} from '../../src/plugins/creatures/creature/simulation.ts';
import type { ShelterBox, Surroundings } from '../../src/plugins/creatures/creature/surroundings.ts';
import { type Scene } from './scenes.ts';
import { HunterDummy, hunterDummySchema } from '../../src/plugins/creatures/target/hunterDummy.ts';

const CONTENT = join(import.meta.dirname, '../../content');

export function readContent(): ContentLibrary {
  const files = readdirSync(CONTENT, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry): [string, unknown] => {
      const path = join(entry.parentPath, entry.name);
      const name = relative(CONTENT, path)
        .split(sep)
        .join('/')
        .replace(/\.json$/, '');
      return [name, JSON.parse(readFileSync(path, 'utf8'))];
    });
  return new ContentLibrary(new Map(files));
}

/** 一轮 90 秒，从雨停记 0：65 到 90 秒下雨，开头 1.5 秒收雨。 */
export function rainAt(time: number): Pick<Surroundings, 'rain' | 'rainIn'> {
  const phase = ((time % 90) + 90) % 90;
  const rain = phase >= 65 ? 1 : Math.max(0, 1 - phase / 1.5);
  return { rain, rainIn: phase >= 65 ? 0 : 65 - phase };
}

export interface StageOptions {
  /** 布景：横梁、桥拱、管口。 */
  readonly scene?: Scene;
  readonly seed?: number;
  readonly ground?: Ground;
  readonly shelters?: readonly ShelterBox[];
  /** 从天气一轮里的第几秒开始。 */
  readonly weather?: number;
  /** 占位猎手的位置；不写就没有。 */
  readonly hunter?: readonly [number, number, number];
  /** 还有别的猎手：要看它挑谁、几个人时怎么打。 */
  readonly others?: readonly (readonly [number, number, number])[];
  /** 猎手站着不动，不自己走位。 */
  readonly still?: boolean;
}

export interface SlotRow {
  readonly from: readonly number[];
  readonly step: readonly number[];
  readonly count: number;
  /** 钉帽朝哪。 */
  readonly up: number[];
  readonly forward: number[];
}

/** 不用引擎和显卡的小舞台：地面、屋檐、天气、一个占位猎手。测试和离线出图共用。 */
export class Stage {
  readonly content = readContent();
  readonly simulation: CreatureSimulation;
  readonly hunter: HunterDummy | undefined;
  /** 全部猎手，第一个就是 hunter。 */
  readonly hunters: readonly HunterDummy[];
  readonly models = new Map<string, ModelAsset>();
  readonly scene: Scene | undefined;
  world: Surroundings;
  time = 0;
  private readonly options: StageOptions;
  private readonly definitions = new Map<string, CreatureDefinition>();

  constructor(options: StageOptions = {}) {
    this.options = options;
    this.simulation = new CreatureSimulation(new Random(options.seed ?? 1));
    const places = [...(options.hunter ? [options.hunter] : []), ...(options.others ?? [])];
    this.hunters = places.map(
      (place, i) =>
        new HunterDummy(i === 0 ? 'hunter' : `hunter_${i + 1}`, hunterDummySchema.parse({}), place),
    );
    [this.hunter] = this.hunters;
    this.scene = options.scene;
    for (const { kind, pose } of options.scene?.slots ?? []) {
      this.simulation.slots.add({ kind, open: () => true, read: () => pose });
    }
    this.world = this.perceive();
  }

  definition(name: string): CreatureDefinition {
    const existing = this.definitions.get(name);
    if (existing) return existing;
    const model = buildBlockout(this.content.load(`creatures/${name}/blockout`, blockoutSchema));
    const definition = loadDefinition(this.content, `creatures/${name}`, model);
    this.models.set(name, model);
    this.definitions.set(name, definition);
    return definition;
  }

  spawn(name: string, options: Partial<SpawnOptions> = {}): Creature {
    return this.simulation.spawn(this.definition(name), {
      position: [0, 0, 0],
      yaw: 0,
      slot: this.scene?.slot,
      ...options,
    });
  }

  /** 场景提供的位置：墙上的钉眼、棚顶的钉位。一排 count 个，从 from 起每个隔 step。 */
  addSlots(kind: string, row: SlotRow): void {
    for (let i = 0; i < row.count; i++) {
      const position = row.from.map((value, axis) => value + row.step[axis] * i);
      this.simulation.slots.add({
        kind,
        open: () => true,
        read: () => ({ position, up: row.up, forward: row.forward }),
      });
    }
  }

  /** 走一个固定步，把伤害交给猎手。 */
  step(): CreatureEvent[] {
    this.time += FIXED_STEP;
    this.world = this.perceive();
    const holds = [...this.simulation.creatures.values()].map(({ held }) => held);
    const input = this.options.still ? { x: 0, z: 0, run: false } : undefined;
    for (const hunter of this.hunters) {
      const held = holds.find((hold) => hold?.target === hunter.id)?.position;
      hunter.update(this.world, input, held, FIXED_STEP);
    }
    const events = this.simulation.step(this.world, FIXED_STEP);
    for (const event of events) {
      if (event.type === 'strike') this.hunters.find(({ id }) => id === event.target)?.receive(event);
    }
    return events;
  }

  run(seconds: number, each?: (events: CreatureEvent[]) => void): void {
    for (let i = 0; i < Math.round(seconds / FIXED_STEP); i++) {
      const events = this.step();
      each?.(events);
    }
  }

  private perceive(): Surroundings {
    return {
      ...rainAt((this.options.weather ?? 16) + this.time),
      ground: this.options.ground ?? FLAT_GROUND,
      shelters: this.options.shelters ?? this.options.scene?.shelters ?? [],
      holds: this.options.scene?.holds,
      solids: this.options.scene?.solids,
      targets: this.hunters,
      walls: this.options.scene?.walls,
    };
  }
}
