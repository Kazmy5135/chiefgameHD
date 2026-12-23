import {
  CASCADES,
  PROBES_PER_CASCADE,
  TOTAL_PROBES,
  cascadeBase,
  cellsOf,
  containsCell,
  probeIndex,
  probeSpacing,
  type Cell,
} from './probeLayout.ts';

/** 新探针要连着更新几次：前几次用来找位置，见 shaders/probes/blend.wgsl。 */
const SETTLING_UPDATES = 4;
/** 平时的更新名额怎么分给各层，由内到外。 */
const CASCADE_SHARES = [1 / 2, 1 / 4, 1 / 8, 1 / 8];
/** 间接光跟上变化的快慢，秒。 */
const RESPONSE_TIME = 2;

export interface ProbeBudget {
  /** 平时每帧更新几个。 */
  readonly steady: number;
  /** 有新探针时每帧最多更新几个。 */
  readonly cold: number;
}

export interface ProbePlan {
  /** 每层最小角的格子坐标和间距，直接给 ProbeGrid。 */
  readonly cascades: Float32Array;
  /** 这一帧要更新的探针编号，内层在前。 */
  readonly updates: Uint32Array<ArrayBuffer>;
  /** 换了位置、旧内容作废的探针。 */
  readonly invalidated: readonly number[];
}

/** 决定每帧更新哪些探针：刚滚进来的优先，其余按层轮流。 */
export class ProbeScheduler {
  private readonly budget: ProbeBudget;
  private readonly bases: (Cell | undefined)[] = Array.from({ length: CASCADES }, () => undefined);
  private readonly pending = new Uint8Array(TOTAL_PROBES);
  private readonly cursors = new Uint32Array(CASCADES);

  constructor(budget: ProbeBudget) {
    this.budget = budget;
  }

  plan(camera: ArrayLike<number>, lowestGround: number): ProbePlan {
    const invalidated: number[] = [];
    for (let cascade = 0; cascade < CASCADES; cascade++) {
      this.scroll(cascade, cascadeBase(cascade, camera, lowestGround), invalidated);
    }
    const updates = this.settling();
    if (updates.length < this.budget.steady) this.rotate(updates, this.budget.steady - updates.length);
    return {
      cascades: new Float32Array(this.bases.flatMap((base, cascade) => [...base!, probeSpacing(cascade)])),
      updates: new Uint32Array(updates),
      invalidated,
    };
  }

  /** 切镜头、跳时刻：全部作废重来，轮流的顺序也回到开头，截图才能重现。 */
  reset(): void {
    this.bases.fill(undefined);
    this.cursors.fill(0);
  }

  /** 每层探针更新一次时，新结果该占多少，使各层的反应时间相同。 */
  blendWeights(dt: number): number[] {
    return CASCADE_SHARES.map((share) => {
      const interval = (PROBES_PER_CASCADE / (this.budget.steady * share)) * dt;
      return 1 - Math.exp(-interval / RESPONSE_TIME);
    });
  }

  private scroll(cascade: number, base: Cell, invalidated: number[]): void {
    const previous = this.bases[cascade];
    if (previous && base.every((value, axis) => value === previous[axis])) return;
    for (const cell of cellsOf(base)) {
      if (previous && containsCell(previous, cell)) continue;
      const index = probeIndex(cascade, cell);
      this.pending[index] = SETTLING_UPDATES;
      invalidated.push(index);
    }
    this.bases[cascade] = base;
  }

  /** 欠得最多的先来：全部探针先各有一次内容，再回头细调位置，切镜头后几帧内就不缺光。 */
  private settling(): number[] {
    const updates: number[] = [];
    for (let owed = SETTLING_UPDATES; owed > 0; owed--) {
      for (let index = 0; index < TOTAL_PROBES && updates.length < this.budget.cold; index++) {
        if (this.pending[index] === owed) updates.push(index);
      }
    }
    for (const index of updates) this.pending[index]--;
    return updates;
  }

  /** 按各层的名额轮流更新；这一帧已经更新过的跳过。 */
  private rotate(updates: number[], count: number): void {
    const taken = new Set(updates);
    CASCADE_SHARES.forEach((share, cascade) => {
      for (let i = 0; i < Math.floor(count * share); i++) {
        const index = cascade * PROBES_PER_CASCADE + scatter(this.cursors[cascade]);
        this.cursors[cascade] = (this.cursors[cascade] + 1) % PROBES_PER_CASCADE;
        if (!taken.has(index)) updates.push(index);
      }
    });
  }
}

/** 把连续的序号打散到整层，相邻探针不会同时变亮，看不出一条更新的前线扫过去。 */
function scatter(cursor: number): number {
  // 与每层探针数互质的步长，走一圈恰好每个一次
  return (cursor * 2741) % PROBES_PER_CASCADE;
}
