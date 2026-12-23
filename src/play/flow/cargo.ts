import { type Entity, Transform } from '#engine';
import type { Good } from '#game';
import type { GoodsConfig } from '../config/level.ts';
import { headingOf, type ReadonlyVec3, scale, add, type Vec3 } from '../math.ts';
import type { Run } from '../run.ts';

/** 成色每掉这么多报一次。 */
const SPOIL_REPORT = 0.1;

/** 一样肉。大件带着淋了几秒雨，成色和价钱跟着变。 */
export class Meat implements Good {
  readonly kind: string;
  soaked = 0;
  /** 扛起来过；没扛过的躺在地上不算掉了。 */
  wasLifted = false;
  private readonly config: GoodsConfig;

  constructor(kind: string, config: GoodsConfig) {
    if (!config.goods[kind]) throw new Error(`content/play/goods.json 里没有 ${kind}`);
    this.kind = kind;
    this.config = config;
  }

  get isHeavy(): boolean {
    return this.config.goods[this.kind].isHeavy;
  }

  get quality(): number {
    const curve = this.config.spoiling;
    const next = curve.findIndex(([seconds]) => seconds > this.soaked);
    if (next < 0) return curve[curve.length - 1][1];
    if (next === 0) return curve[0][1];
    const [[from, high], [to, low]] = [curve[next - 1], curve[next]];
    return high + ((low - high) * (this.soaked - from)) / (to - from);
  }

  get price(): number {
    return Math.round(this.config.goods[this.kind].price * this.quality);
  }

  /** 抄一份此刻的，结账、事件里用。 */
  snapshot(): Good {
    const { kind, quality, price, isHeavy } = this;
    return { kind, quality, price, isHeavy };
  }
}

/** 掉在地上的一件大的。 */
interface Dropped {
  readonly meat: Meat;
  readonly entity: Entity;
  readonly position: Vec3;
}

/** 手里的货：进了箱子的小件、肩上的、掉在地上的。 */
export class Cargo {
  readonly packed: Meat[] = [];
  carried: Meat | undefined;
  readonly dropped: Dropped[] = [];
  private readonly run: Run;
  private reported = 1;
  /** 肩上那件的实体。 */
  private shouldered: Entity | undefined;

  constructor(run: Run) {
    this.run = run;
  }

  get goods(): readonly Meat[] {
    return this.packed;
  }

  get money(): number {
    return this.packed.reduce((sum, { price }) => sum + price, 0);
  }

  /** 割下来一样：小件进箱子，大件落在脚边。 */
  gain(kind: string, position: ReadonlyVec3): void {
    const meat = new Meat(kind, this.run.goods);
    if (meat.isHeavy) this.lay(meat, position);
    else this.packed.push(meat);
    this.run.emit({ type: 'gained', good: meat.snapshot(), position: [...position] });
  }

  nearestDropped(point: ReadonlyVec3, reach: number): Dropped | undefined {
    return this.dropped.find(
      ({ position }) => Math.hypot(position[0] - point[0], position[2] - point[2]) < reach,
    );
  }

  lift(item: Dropped): void {
    this.dropped.splice(this.dropped.indexOf(item), 1);
    this.run.despawn(item.entity);
    this.carried = item.meat;
    item.meat.wasLifted = true;
    this.shoulder(item.meat.kind);
    this.reported = item.meat.quality;
    this.run.emit({ type: 'lifted', good: item.meat.snapshot(), position: [...item.position] });
  }

  /** 放在身前；身前没地就放在最近踩实的地方，不会掉进深水里找不着。 */
  putDown(): void {
    const { run, carried } = this;
    if (!carried) return;
    this.unload();
    const ahead = add(run.body.position, scale(headingOf(run.facing), 0.8));
    const ground = run.terrain.groundAt(ahead);
    this.lay(carried, ground ? [ahead[0], ground.height, ahead[2]] : run.body.lastFirm);
    run.emit({ type: 'dropped', good: carried.snapshot(), position: [...run.body.position] });
  }

  /** 交货：肩上的也算进去。 */
  handOver(): void {
    if (this.carried) this.packed.push(this.carried);
    this.unload();
  }

  /** 跟着肩上的挂点走，人怎么颠它怎么颠。 */
  private shoulder(kind: string): void {
    const { goods, hunter, spawn, figure } = this.run;
    const prefab = goods.goods[kind].carriedPrefab;
    if (!prefab) throw new Error(`${kind} 是大件，要写 carriedPrefab 才扛得起来`);
    const components = { Attachment: { node: hunter.shoulder } };
    this.shouldered = spawn({ name: `carried_${kind}`, prefab, components }, figure);
  }

  private unload(): void {
    this.carried = undefined;
    if (this.shouldered !== undefined) this.run.despawn(this.shouldered);
    this.shouldered = undefined;
  }

  update(isRaining: boolean, isHunterSheltered: boolean, dt: number): void {
    if (!isRaining) return;
    if (this.carried && !isHunterSheltered) this.soak(this.carried, this.run.body.position, dt);
    for (const { meat, position } of this.dropped)
      if (!this.run.terrain.isSheltered(position)) this.soak(meat, position, dt);
  }

  private soak(meat: Meat, position: ReadonlyVec3, dt: number): void {
    meat.soaked += dt;
    if (this.reported - meat.quality < SPOIL_REPORT) return;
    this.reported = meat.quality;
    this.run.emit({ type: 'spoiled', good: meat.snapshot(), position: [...position] });
  }

  private lay(meat: Meat, position: ReadonlyVec3): void {
    const { prefab } = this.run.goods.goods[meat.kind];
    if (!prefab) throw new Error(`${meat.kind} 是大件，要写 prefab 才画得出来`);
    const entity = this.run.spawn({ name: `meat_${meat.kind}`, prefab });
    this.run.world.require(entity, Transform).position.set(position);
    this.dropped.push({ meat, entity, position: [...position] });
  }
}
