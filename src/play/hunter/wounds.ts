import type { Entity } from '#engine';
import { type CreatureReport, creatureReports } from '../../plugins/creatures/index.ts';
import { add, normalize, type ReadonlyVec3, type Vec3 } from '../math.ts';
import type { Run } from '../run.ts';
import type { Foe } from '../scene/creatures.ts';
import type { Sky } from '../scene/sky.ts';

type Strike = Extract<CreatureReport['event'], { type: 'strike' }>;

/** 淋雨、泡水的伤害攒着，每隔这么久报一次，秒。 */
const SCALD_REPORT = 0.5;
/** 被抓着的时候，身子吊在抓点下面多少米。 */
const HANG = 1.1;
/** 被抓着最多这么久，怪那边没放手也掉下来，秒。 */
const HELD_LIMIT = 6;

/** 人的血：挨打、淋雨、泡水、倒地。 */
export class Wounds {
  health: number;
  /** 打不着还剩几秒。 */
  grace = 0;
  isScalded = false;
  isSheltered = true;
  heldBy: Foe | undefined;
  /** 最近打过来的怪，盯着看用。 */
  attacker: Foe | undefined;
  /** 正看着过场，打不着也淋不着。 */
  isSpared = false;
  /** 雨烫平时的几成。 */
  rainShare = 1;
  /** 泡在深水里几秒了；没泡是 undefined。 */
  drowning: number | undefined;
  private readonly run: Run;
  private seen = 0;
  private wetFor = 0;
  private heldFor = 0;
  private readonly owed = { damage: 0, wait: 0, kind: 'scald' };

  constructor(run: Run) {
    this.run = run;
    this.health = run.hunter.health;
  }

  get isDown(): boolean {
    return this.health <= 0;
  }

  get isInvulnerable(): boolean {
    const { action } = this.run;
    return (
      this.isSpared ||
      this.grace > 0 ||
      action.within(action.timing?.safe) ||
      action.is('get_up', 'climb_out')
    );
  }

  update(sky: Sky, time: number, dt: number): void {
    this.grace = Math.max(0, this.grace - dt);
    this.takeStrikes(time);
    this.hang(dt);
    if (this.isDown) return;
    this.soak(sky, dt);
    this.drown(dt);
  }

  restore(): void {
    this.health = this.run.hunter.health;
    this.grace = this.run.hunter.hurt.respawnGrace;
    this.drowning = undefined;
    this.heldBy = undefined;
    this.wetFor = 0;
    this.owed.damage = 0;
  }

  private takeStrikes(time: number): void {
    // 怪只在换状态时报，一出场就睡着、打着盹的没人说，替它们说一声
    for (const { entity, kind: creature, state: name, position } of this.run.foes.newcomers.splice(0))
      this.run.emit({
        type: 'creature',
        entity,
        creature,
        event: 'state',
        name,
        position: [...position],
        strength: 1,
      });
    const reports = creatureReports(this.run.world, this.seen);
    this.seen = time;
    for (const { entity, event } of reports) {
      this.relay(entity, event);
      if (event.type !== 'strike' || event.target !== this.run.targetId || this.isDown) continue;
      const foe = this.run.foes.get(entity);
      if (foe) this.takeStrike(foe, entity, event);
    }
  }

  /** 怪的动静转给声音、特效：它们不能直接读怪物插件。 */
  private relay(entity: Entity, event: CreatureReport['event']): void {
    const foe = this.run.foes.get(entity);
    if (!foe || event.type === 'strike') return;
    const base = { type: 'creature', entity, creature: foe.kind, event: event.type } as const;
    if (event.type === 'footfall') {
      const { foot: name, position, strength } = event;
      this.run.emit({ ...base, name, position: position as Vec3, strength });
    } else {
      const name = event.type === 'state' ? event.to : event.name;
      if (event.type === 'signal') foe.hear(name);
      this.run.emit({ ...base, name, position: [...foe.position], strength: 1 });
    }
  }

  private takeStrike(foe: Foe, entity: Entity, strike: Strike): void {
    const { run } = this;
    const { damage, kind, push, hold, position, evaded } = strike;
    // 抓着甩出去的那一下躲不掉
    if (evaded || (this.isInvulnerable && this.heldBy !== foe)) {
      run.emit({ type: 'dodged', source: entity, position: [...run.body.position] });
      return;
    }
    this.attacker = foe;
    const direction = normalize([push[0], 0, push[2]]);
    const isThrown = this.heldBy === foe;
    if (hold) {
      this.heldBy = foe;
      this.heldFor = 0;
      run.action.stop();
    } else {
      if (isThrown) this.heldBy = undefined;
      run.body.push(push as Vec3);
    }
    this.lose(damage, { kind, source: entity, position: position as Vec3, direction });
    if (this.isDown || hold) return;
    const isHeavy = damage >= run.hunter.hurt.heavy;
    if (isHeavy) this.grace = isThrown ? run.hunter.hurt.thrownGrace : run.hunter.hurt.grace;
    this.flinch(isHeavy);
    run.jolt(isHeavy ? 0.06 : 0.02, isHeavy ? 0.8 : 0.3);
  }

  /** 轻的不打断抡锤、翻滚、扛货；重的什么都打断。 */
  private flinch(isHeavy: boolean): void {
    const { action } = this.run;
    if (!isHeavy && action.name !== 'none') return;
    action.start(isHeavy ? 'hurt_heavy' : 'hurt_light');
  }

  private lose(
    damage: number,
    from: { kind: string; source: Entity | undefined; position: ReadonlyVec3; direction: ReadonlyVec3 },
  ): void {
    this.health = Math.max(0, this.health - damage);
    this.run.emit({ type: 'hurt', damage, health: this.health, ...from });
  }

  private hang(dt: number): void {
    if (!this.heldBy) return;
    const { body, targetId } = this.run;
    this.heldFor += dt;
    const grip = this.heldBy.heldPosition(targetId);
    if (!grip || this.heldFor > HELD_LIMIT || this.isDown) {
      this.heldBy = undefined;
      return;
    }
    body.velocity.fill(0);
    const goal = add(grip, [0, -HANG, 0]);
    const share = 1 - Math.exp(-18 * dt);
    for (let axis = 0; axis < 3; axis++) body.position[axis] += (goal[axis] - body.position[axis]) * share;
  }

  private soak(sky: Sky, dt: number): void {
    const { body, terrain, level, foes } = this.run;
    const { rain } = level;
    this.isSheltered =
      terrain.isSheltered(body.position) || foes.all.some((foe) => foe.shelters(body.position));
    const isWet = sky.isRaining && !this.isSheltered;
    const isHotWater =
      !sky.isRaining && sky.sinceRain < rain.hotWater.seconds && body.isWading && !this.isSheltered;
    this.isScalded = isWet || isHotWater;
    this.wetFor = isWet ? this.wetFor + dt : 0;
    if (this.isSpared) return;
    if (isWet) this.owe('scald', (this.wetFor < 1 ? rain.first : rain.perSecond) * this.rainShare * dt);
    else if (isHotWater) this.owe('scald', rain.hotWater.perSecond * this.rainShare * dt);
    this.settleOwed(dt);
  }

  private drown(dt: number): void {
    const { body, level, action, emit, terrain } = this.run;
    if (this.drowning === undefined) {
      if (!body.isDrowned || this.heldBy) return;
      this.drowning = 0;
      action.stop();
      emit({ type: 'fell_in', position: [body.position[0], terrain.levels.water, body.position[2]] });
    }
    this.drowning += dt;
    this.owe('drown', level.deepWater.perSecond * dt);
    if (this.drowning < level.deepWater.seconds) return;
    this.drowning = undefined;
    body.climbBack();
    action.start('climb_out');
    emit({ type: 'climbed_out', position: [...body.position] });
  }

  private owe(kind: string, damage: number): void {
    this.owed.kind = kind;
    this.owed.damage += damage;
  }

  private settleOwed(dt: number): void {
    const { owed } = this;
    owed.wait -= dt;
    // 半秒扣一次，扣到底的那一下不等
    if (owed.damage <= 0 || (owed.wait > 0 && owed.damage < this.health)) return;
    this.lose(owed.damage, {
      kind: owed.kind,
      source: undefined,
      position: [...this.run.body.position],
      direction: [0, -1, 0],
    });
    owed.damage = 0;
    owed.wait = SCALD_REPORT;
  }
}
