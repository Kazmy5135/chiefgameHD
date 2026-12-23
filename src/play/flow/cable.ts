import type { Entity } from '#engine';
import type { Run } from '../run.ts';
import { findNamed } from '../scene/named.ts';

/** 绕在锚点上的钢缆，绕一圈多一圈。 */
export class Cable {
  private readonly run: Run;
  private readonly loops: Entity[] = [];

  constructor(run: Run) {
    this.run = run;
  }

  /** 在叫 post 的实体上再绕一圈。 */
  addLoop(post: string): void {
    const { run } = this;
    const { prefab, rise, turn } = run.level.boss.loop;
    const count = this.loops.length;
    const Transform = { position: [0, rise * count, 0], rotation: [0, turn * count, 0] };
    this.loops.push(
      run.spawn({ name: 'cable_loop', prefab, components: { Transform } }, findNamed(run.world, post)),
    );
  }

  clear(): void {
    for (const loop of this.loops) this.run.despawn(loop);
    this.loops.length = 0;
  }
}
