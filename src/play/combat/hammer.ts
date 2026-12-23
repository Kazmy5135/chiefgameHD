import type { Blow } from '../config/hunter.ts';
import { add, headingOf, normalize, scale, sub } from '../math.ts';
import type { Run } from '../run.ts';
import type { Foe } from '../scene/creatures.ts';
import { assistedYaw, chestOf, struckBy } from './aim.ts';

const SWINGS = ['swing_1', 'swing_2', 'swing_3'] as const;
/** 上一锤完了这么久之内再按，接着往下连。 */
const COMBO_MEMORY = 0.5;

/** 抡锤：三连、蓄力、砸。 */
export class Hammer {
  /** 蓄了几成。 */
  charge = 0;
  private readonly run: Run;
  private step = 0;
  private sinceSwing = Infinity;
  private heldFor = 0;
  private wasFull = false;
  /** 这一下打过谁了。 */
  private readonly landed = new Set<Foe>();
  private hasClanged = false;

  constructor(run: Run) {
    this.run = run;
  }

  /** 能不能出手由外面定；wanted 是想朝哪打。返回有没有开始抡。 */
  tryStart(wanted: number): boolean {
    const { action, controls } = this.run;
    if (!controls.has('attack') || !action.canChain) return false;
    controls.take('attack');
    this.step = this.sinceSwing < COMBO_MEMORY ? (this.step + 1) % SWINGS.length : 0;
    this.begin(SWINGS[this.step], wanted);
    return true;
  }

  update(dt: number, wanted: number): void {
    const { action, controls } = this.run;
    this.sinceSwing = action.is(...SWINGS) ? 0 : this.sinceSwing + dt;
    this.heldFor = controls.intent.isAttackHeld ? this.heldFor + dt : 0;
    if (action.is('charge')) this.wind(dt, wanted);
    else {
      this.charge = action.is('smash') ? this.charge : 0;
      // 第一下抡完还按着，就接成蓄力
      if (this.heldFor > this.run.hunter.hammer.holdAfter && action.is(...SWINGS) && action.canChain) {
        action.start('charge');
        this.run.emit({ type: 'action', name: 'charge', position: [...this.run.body.position] });
        this.wasFull = false;
      }
    }
    this.land();
  }

  private wind(dt: number, wanted: number): void {
    const { controls, hunter, body, emit } = this.run;
    this.charge = Math.min(1, this.charge + dt / hunter.hammer.fullAfter);
    if (this.charge === 1 && !this.wasFull) {
      this.wasFull = true;
      emit({ type: 'charged', position: [...body.position] });
    }
    if (!controls.intent.isAttackHeld) this.begin('smash', wanted);
  }

  private begin(name: (typeof SWINGS)[number] | 'smash', wanted: number): void {
    const { run } = this;
    run.action.start(name);
    run.facing = assistedYaw(run, wanted);
    this.landed.clear();
    this.hasClanged = false;
    run.emit({ type: 'action', name, position: [...run.body.position] });
  }

  private land(): void {
    const { action, emit, body } = this.run;
    const isSmash = action.is('smash');
    if (!isSmash && !action.is(...SWINGS)) return;
    const { hit } = action.timing!;
    if (action.passed(hit?.[0])) emit({ type: 'whoosh', isHeavy: isSmash, position: [...body.position] });
    if (!action.within(hit)) return;
    const { swings, smash } = this.run.hunter.hammer;
    const blow = isSmash ? smash : swings[SWINGS.indexOf(action.name as (typeof SWINGS)[number])];
    for (const { foe, sphere } of struckBy(this.run, blow.reach, blow.arc)) {
      if (this.landed.has(foe)) continue;
      this.landed.add(foe);
      this.strike(foe, sphere, blow, isSmash);
    }
    this.clang(blow, isSmash);
  }

  private strike(
    foe: Foe,
    sphere: Parameters<Foe['strike']>[0]['sphere'],
    blow: Blow,
    isSmash: boolean,
  ): void {
    const { run } = this;
    const { weakest } = run.hunter.hammer;
    const power = isSmash ? weakest + (1 - weakest) * this.charge : 1;
    const from = chestOf(run);
    const kind = isSmash ? 'smash' : 'hammer';
    const base = blow.damage * power;
    const outcome = foe.strike({ from, sphere, damage: base, impact: blow.impact * power, kind });
    const direction = normalize(sub(sphere.position, from));
    const isShell = outcome.plated || outcome.damage < base * 0.45;
    const hitStop = blow.hitStop * (outcome.killed ? 1.6 : isShell ? 0.7 : 1);
    run.emit({
      type: 'hit',
      weapon: kind,
      target: foe.entity,
      creature: foe.kind,
      part: outcome.part,
      position: add(sphere.position, scale(direction, -sphere.radius * 0.8)),
      direction,
      damage: outcome.damage,
      surface: isShell ? 'shell' : 'flesh',
      power: isSmash ? this.charge : 0,
      limb: outcome.limb === 'whole' ? undefined : outcome.limb,
      isWeakSpot: outcome.damage > base * 1.3,
      isKill: outcome.killed,
      hitStop,
    });
    run.jolt(hitStop, blow.kick * power);
  }

  /** 没打中怪：砸到墙当的一声；重砸总会砸到地。 */
  private clang(blow: Blow, isSmash: boolean): void {
    const { run } = this;
    if (this.hasClanged || this.landed.size > 0) return;
    const heading = headingOf(run.facing);
    const wall = run.terrain.wallAhead(chestOf(run), heading, blow.reach * 0.8);
    if (!wall && !isSmash) return;
    this.hasClanged = true;
    const ground = add(run.body.position, scale(heading, blow.reach * 0.7));
    run.emit({
      type: 'clang',
      position: wall ?? ground,
      direction: wall ? scale(heading, -1) : [0, 1, 0],
      surface: wall ? 'metal' : run.body.surface,
      power: isSmash ? this.charge : 0,
    });
    run.jolt(blow.hitStop * 0.5, blow.kick * 0.6);
  }
}
