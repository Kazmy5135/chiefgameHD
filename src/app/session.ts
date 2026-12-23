import type { Shortcuts } from './shortcuts.ts';

/** 打开页面后人在做的一件事：逛场景，或者在展台上看怪。 */
export interface Session {
  readonly shortcuts: Shortcuts;
  /** 每帧渲染之前：听输入、摆镜头。 */
  update(elapsed: number): void;
  /** 这一帧世界走几秒；不写就和真实时间一样。停着、顿帧时比它小。 */
  pace?(elapsed: number): number;
  /** 每帧开头等一下：重新载入场景时，等完再接着画。 */
  prepare?(): Promise<void>;
  /** 每帧渲染之后：界面跟上。 */
  refresh(): void;
}

/** 换场景、换画质都要重开页面。没提到的参数原样留着，写 undefined 的去掉。 */
export function reopen(changes: Readonly<Record<string, string | undefined>>): void {
  const params = new URLSearchParams(location.search);
  for (const [name, value] of Object.entries(changes)) {
    if (value === undefined) params.delete(name);
    else params.set(name, value);
  }
  location.search = params.toString();
}
