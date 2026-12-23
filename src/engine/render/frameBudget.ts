/** 光照的省法有几档：0 最好，3 最省。各档只改每帧算多少，不清历史，随时能切。 */
export type Economy = 0 | 1 | 2 | 3;

/** 为了赶上帧率，这一帧省到什么程度。 */
export interface Thrift {
  /** 内部分辨率在画质档位的基础上再乘多少。 */
  readonly renderScale: number;
  readonly economy: Economy;
}

export const NO_THRIFT: Thrift = { renderScale: 1, economy: 0 };

/** 一级比一级省。雨、倒影、影子始终都在。 */
export const THRIFT_LADDER: readonly Thrift[] = [
  NO_THRIFT,
  { renderScale: 1, economy: 1 },
  { renderScale: 0.87, economy: 1 },
  { renderScale: 0.87, economy: 2 },
  { renderScale: 0.77, economy: 2 },
  { renderScale: 0.77, economy: 3 },
  { renderScale: 0.67, economy: 3 },
];

/** 60 帧，留一点余量给显示器的误差。 */
const TARGET_MS = 1000 / 60;
const SLOW_MS = TARGET_MS * 1.1;
/** 显卡自己就要画满目标的这么多，而且占到实际一帧的这么多，才算是它拖慢的；不然是主线程慢，省画质没有用。 */
const GPU_BUSY = 0.8;
/** 主线程慢时显卡会自动降频，单看它画多久会冤枉它，所以还要和实际一帧比。 */
const GPU_SHARE = 0.7;
/** 显卡只用到一帧的这么多，退回好一级也撑得住。 */
const GPU_RELAXED = 0.65;
/** 连着慢这么久才降，偶尔一顿不算。 */
const SLOW_SECONDS = 2.5;
const RELAXED_SECONDS = 8;
/** 升上去又撑不住时，下次多等几倍再试，免得来回切。 */
const MAX_PATIENCE = 16;
const SMOOTHING = 0.05;
/** 切到后台再回来会隔很久，不能当成画得慢。 */
const LONGEST_INTERVAL_MS = 100;

/** 盯着帧率，赶不上就省一级，宽裕了再还回来。 */
export class FrameBudget {
  private level = 0;
  private interval = TARGET_MS;
  private slowFor = 0;
  private relaxedFor = 0;
  private patience = 1;
  private hasJustRisen = false;

  get thrift(): Thrift {
    return THRIFT_LADDER[this.level];
  }

  /** 每帧调一次。sinceLast 是离上一帧多久，gpu 是显卡画一帧多久，都是毫秒；量不到显卡时传 undefined。 */
  observe(sinceLast: number, gpu: number | undefined): void {
    const interval = Math.min(sinceLast, LONGEST_INTERVAL_MS);
    this.interval += (interval - this.interval) * SMOOTHING;
    const seconds = interval / 1000;
    const gpuLimit = Math.max(TARGET_MS * GPU_BUSY, this.interval * GPU_SHARE);
    const isSlow = this.interval > SLOW_MS && (gpu === undefined || gpu > gpuLimit);
    const isRelaxed = this.interval < SLOW_MS && gpu !== undefined && gpu < TARGET_MS * GPU_RELAXED;
    this.slowFor = isSlow ? this.slowFor + seconds : 0;
    this.relaxedFor = isRelaxed ? this.relaxedFor + seconds : 0;
    if (this.slowFor > SLOW_SECONDS) this.save();
    else if (this.relaxedFor > RELAXED_SECONDS * this.patience) this.restore();
  }

  private save(): void {
    if (this.hasJustRisen) this.patience = Math.min(MAX_PATIENCE, this.patience * 2);
    this.move(1);
    this.hasJustRisen = false;
  }

  private restore(): void {
    this.hasJustRisen = this.level > 0;
    this.move(-1);
  }

  private move(steps: number): void {
    this.level = Math.min(THRIFT_LADDER.length - 1, Math.max(0, this.level + steps));
    this.slowFor = 0;
    this.relaxedFor = 0;
  }
}
