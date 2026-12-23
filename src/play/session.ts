import {
  type ContentLibrary,
  type Entity,
  Interpolated,
  type Levels,
  type PluginContext,
  type SystemContext,
  Transform,
  type Weather,
  type World,
} from '#engine';
import { Game, type GameEvent, GameEventLog, type GameMode, type GameState, type Settlement } from '#game';
import { startEncounter } from '../plugins/creatures/index.ts';
import { Hammer } from './combat/hammer.ts';
import { Hook } from './combat/hook.ts';
import { actionsSchema, hunterSchema, type HunterConfig, type ActionTable } from './config/hunter.ts';
import {
  goodsSchema,
  type CutsceneConfig,
  type GoodsConfig,
  type LevelConfig,
  levelSchema,
} from './config/level.ts';
import { BossFight } from './flow/bossFight.ts';
import { Cargo } from './flow/cargo.ts';
import { Cutscenes } from './flow/cutscenes.ts';
import { Director } from './flow/director.ts';
import { Interactions } from './flow/interactions.ts';
import { ActionPlayer } from './hunter/actionPlayer.ts';
import { Body } from './hunter/body.ts';
import { HunterControl } from './hunter/hunter.ts';
import { Controls } from './hunter/intent.ts';
import { Wounds } from './hunter/wounds.ts';
import type { Vec3 } from './math.ts';
import type { Run } from './run.ts';
import { Foes } from './scene/creatures.ts';
import { Sky } from './scene/sky.ts';
import { Terrain } from './scene/terrain.ts';

/** 一局里的全部部件，重来时整份换掉。 */
interface Parts {
  readonly run: Run;
  readonly sky: Sky;
  readonly wounds: Wounds;
  readonly hammer: Hammer;
  readonly hook: Hook;
  readonly cargo: Cargo;
  readonly boss: BossFight;
  readonly interactions: Interactions;
  readonly director: Director;
  readonly control: HunterControl;
  readonly cutscenes: Cutscenes;
}

/** 顿帧、镜头推一下：由画面那边接。 */
export interface Feel {
  jolt(hitStop: number, kick: number): void;
}

/**
 * 一局：从推门到结账。每个固定步走一次，不碰画面，测试里直接跑。
 * 场景每次载入以后调 begin，之后 start。
 */
export class PlaySession {
  readonly controls = new Controls();
  /** 替人玩的；换上以后每一步先由它按键。 */
  pilot: { update(dt: number): void } | undefined;
  readonly events = new GameEventLog();
  /** 镜头在哪、朝哪；画面那边每帧写。 */
  readonly camera: { position: Vec3; forward: Vec3 } = { position: [0, 0, 0], forward: [0, 0, 1] };
  timeScale = 1;
  mode: GameMode = 'title';
  readonly level: LevelConfig;
  feel: Feel = { jolt: () => undefined };
  private readonly context: Pick<PluginContext, 'spawn' | 'despawn'>;
  private readonly hunter: HunterConfig;
  private readonly actions: ActionTable;
  private readonly goods: GoodsConfig;
  private parts: Parts | undefined;
  private settlement: Settlement | undefined;
  private figure: Entity = 0;
  private downFor = 0;
  private now = 0;
  private lastSky: Sky['stage'] = 'clear';

  constructor(context: Pick<PluginContext, 'spawn' | 'despawn'>, content: ContentLibrary, level: string) {
    this.context = context;
    this.level = content.load(level, levelSchema);
    this.hunter = content.load(this.level.hunter, hunterSchema);
    this.actions = content.load(this.hunter.actions, actionsSchema);
    this.goods = content.load('play/goods', goodsSchema);
  }

  get isReady(): boolean {
    return this.parts !== undefined;
  }

  get body(): Body {
    return this.current.run.body;
  }

  get foes(): Foes {
    return this.current.run.foes;
  }

  get terrain(): Terrain {
    return this.current.run.terrain;
  }

  get control(): HunterControl {
    return this.current.control;
  }

  private get current(): Parts {
    if (!this.parts) throw new Error('场景载入以后还没调 begin');
    return this.parts;
  }

  /** 场景刚载入：把人放到起点，停在标题。 */
  begin(world: World, weather: Weather, levels: Levels, time: number): void {
    const { position, facing } = this.level.start;
    const entity = this.context.spawn({
      name: 'hunter',
      components: { Transform: { position, rotation: [0, facing, 0] } },
    });
    this.figure = this.context.spawn({ name: 'hunter_figure', prefab: this.hunter.body }, entity);
    const from = world.require(entity, Transform);
    world.set(entity, Interpolated, { position: from.position.slice(), rotation: from.rotation.slice() });
    this.parts = this.assemble(world, weather, levels, entity);
    this.mode = 'title';
    this.settlement = undefined;
    this.downFor = 0;
    this.now = time;
    this.controls.forget();
    this.parts.control.place();
    world.set(world.create(), Game, { state: this.state, events: this.events });
    startEncounter(world, this.level.encounter);
    for (const { prefab, position } of this.level.extras)
      this.context.spawn({ prefab, components: { Transform: { position } } });
    this.parts.run.foes.update();
    this.parts.sky.update(time);
  }

  /** 能绕钢缆的几处在哪。 */
  get anchors(): readonly Vec3[] {
    return this.current.boss.anchors.map(({ position }) => position);
  }

  /** 过场时镜头固定在这；没有就跟着人。 */
  get view(): CutsceneConfig | undefined {
    return this.parts?.cutscenes.view;
  }

  /** 开场不看了，人直接站到门外。 */
  skipEntrance(): void {
    this.current.cutscenes.skip();
  }

  start(weather: Weather, time: number): void {
    weather.offset += this.level.weatherAtStart - weather.phase(time);
    this.controls.forget();
    this.controls.intent.yaw = this.current.run.facing;
    this.current.control.showToCreatures(true);
    this.current.cutscenes.enter();
    this.mode = 'playing';
    this.emit({ type: 'started' });
  }

  pause(): void {
    if (this.mode !== 'playing') return;
    this.mode = 'paused';
    this.controls.forget();
    this.emit({ type: 'paused' });
  }

  resume(): void {
    if (this.mode !== 'paused') return;
    this.mode = 'playing';
    this.emit({ type: 'resumed' });
  }

  /** 一个固定步。 */
  step({ levels, time, dt }: Pick<SystemContext, 'levels' | 'time' | 'dt'>): void {
    this.now = time;
    const { run, sky, wounds, hook, cargo, boss, interactions, director, control, cutscenes } = this.current;
    run.terrain.levels = levels;
    sky.update(time);
    run.foes.update();
    if (this.mode !== 'playing') return;
    this.announceSky(sky);
    this.controls.update(dt);
    this.pilot?.update(dt);
    const isStaged = cutscenes.update(dt);
    if (this.mode !== 'playing') return;
    wounds.update(sky, time, dt);
    if (wounds.isDown) this.lie(dt);
    else {
      control.update(dt);
      // 重的一下会把肩上的震掉
      if (cargo.carried && run.action.is('hurt_heavy')) cargo.putDown();
      if (wounds.heldBy || wounds.drowning !== undefined) cargo.putDown();
    }
    hook.update(dt, this.camera.position);
    interactions.update(!isStaged && control.isAble && run.action.canCancel, dt);
    cargo.update(sky.isRaining, wounds.isSheltered, dt);
    boss.update(dt);
    // 过秤时肉已经交了，目标别再往回跳
    if (!cutscenes.isWeighing) director.update(dt);
    control.place();
    if (director.timeLeft <= 0) this.settle('collapsed');
  }

  /** 倒地：躺一会儿，回到最近的屋檐。 */
  private lie(dt: number): void {
    const { run, wounds, hook, cargo, director, control } = this.current;
    const { action, body } = run;
    action.update(dt);
    if (this.downFor === 0) {
      cargo.putDown();
      hook.letGo();
      control.showToCreatures(false);
      action.start('knockdown');
      director.countDeath();
      this.emit({ type: 'down', position: [...body.position] });
    }
    body.update([0, 0], 6, dt);
    this.downFor += dt;
    if (this.downFor < this.hunter.hurt.downSeconds) return;
    this.downFor = 0;
    const { position, facing } = director.checkpoint;
    body.place(position);
    run.facing = (facing * Math.PI) / 180;
    wounds.restore();
    this.controls.forget();
    this.controls.intent.yaw = run.facing;
    control.showToCreatures(true);
    action.start('get_up');
    this.emit({ type: 'respawned', position: [...body.position] });
  }

  private announceSky({ stage }: Sky): void {
    const before = this.lastSky;
    this.lastSky = stage;
    if (stage === before) return;
    if (stage === 'warning') this.emit({ type: 'rain', stage: 'warning' });
    else if (stage === 'rain') this.emit({ type: 'rain', stage: 'start' });
    else if (before === 'rain') this.emit({ type: 'rain', stage: 'stop' });
  }

  /** 扛着大件就先挂上秤，指针转到头再结账。 */
  private deliver(): void {
    const { cargo, cutscenes } = this.current;
    const prefab = cargo.carried && this.goods.goods[cargo.carried.kind].carriedPrefab;
    if (!prefab) return this.settle('delivered');
    cargo.handOver();
    cutscenes.weigh(prefab, () => this.settle('delivered'));
  }

  private settle(outcome: Settlement['outcome']): void {
    const { cargo, director, control } = this.current;
    const goods = cargo.goods.map((meat) => meat.snapshot());
    this.settlement = {
      outcome,
      goods,
      // 裂隙塌了，货留在里面，一分不值
      total: outcome === 'delivered' ? cargo.money : 0,
      deaths: director.deaths,
      seconds: director.elapsed,
    };
    this.mode = 'settled';
    this.controls.forget();
    control.showToCreatures(false);
    this.emit({ type: 'settled', settlement: this.settlement });
  }

  private emit(event: GameEvent): void {
    this.events.push(event, this.now);
  }

  private assemble(world: World, weather: Weather, levels: Levels, entity: Entity): Parts {
    const { level, hunter, goods, controls, context } = this;
    const terrain = new Terrain(world, levels);
    const run: Run = {
      world,
      level,
      hunter,
      goods,
      terrain,
      controls,
      entity,
      figure: this.figure,
      targetId: `hunter_${entity}`,
      foes: new Foes(world, level),
      body: new Body(terrain, level.start.position, hunter.radius),
      action: new ActionPlayer(this.actions),
      facing: (level.start.facing * Math.PI) / 180,
      emit: (event) => this.emit(event),
      jolt: (hitStop, kick) => this.feel.jolt(hitStop, kick),
      spawn: (config, parent) => context.spawn(config, parent),
      despawn: (doomed) => context.despawn(doomed),
    };
    const sky = new Sky(weather, level.rain.threshold);
    const wounds = new Wounds(run);
    const [hammer, hook, cargo] = [new Hammer(run), new Hook(run), new Cargo(run)];
    const boss = new BossFight(run, hook);
    const interactions = new Interactions(run, cargo, boss, () => this.deliver());
    const director = new Director(run, { boss, cargo, wounds, sky, interactions });
    const control = new HunterControl(run, { hammer, hook, wounds, cargo, interactions });
    const cutscenes = new Cutscenes(run);
    return { run, sky, wounds, hammer, hook, cargo, boss, interactions, director, control, cutscenes };
  }

  /** 给界面、声音、动作、特效看的状态；对象一直是这一个，内容现取。 */
  readonly state: GameState = liveState(
    this,
    () => this.current,
    () => this.settlement,
  );
}

function liveState(
  session: Pick<PlaySession, 'mode' | 'camera' | 'timeScale'>,
  parts: () => Parts,
  settlement: () => Settlement | undefined,
): GameState {
  return {
    get mode() {
      return session.mode;
    },
    get stage() {
      return parts().director.stage;
    },
    get objective() {
      return parts().director.current;
    },
    get waypoint() {
      return parts().director.waypoint;
    },
    get timeLeft() {
      return parts().director.timeLeft;
    },
    get elapsed() {
      return parts().director.elapsed;
    },
    get deaths() {
      return parts().director.deaths;
    },
    get goods() {
      return parts().cargo.goods;
    },
    get money() {
      return parts().cargo.money;
    },
    get hunter() {
      return parts().control;
    },
    get boss() {
      return parts().boss.state;
    },
    get sky() {
      return parts().sky;
    },
    get prompt() {
      return parts().interactions.prompt;
    },
    get settlement() {
      return settlement();
    },
    get camera() {
      return session.camera;
    },
    get timeScale() {
      return session.timeScale;
    },
  };
}
