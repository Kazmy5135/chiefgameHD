/** 左右互换名字：`leg_l1_femur` ↔ `leg_r1_femur`。中间的部件原样返回。 */
export function mirrorName(name: string): string {
  return name.replace(/_([lr])(?=\d|_|\.|\*|$)/, (_, side: string) => (side === 'l' ? '_r' : '_l'));
}

export function isLeft(name: string): boolean {
  return /_l(?=\d|_|\.|\*|$)/.test(name);
}

/** 不是名字、镜像时原样保留的字段。 */
const VERBATIM = new Set(['type', 'spring']);

/** 把名字带 `_l` 的条目复制一份到右侧，内部引用的名字一起换；右侧已经写了的不动。 */
export function withRightSide<T extends object>(entries: Readonly<Record<string, T>>): Map<string, T> {
  const result = new Map(Object.entries(entries));
  for (const [name, value] of Object.entries(entries)) {
    const other = mirrorName(name);
    if (!isLeft(name) || result.has(other)) continue;
    const copy = Object.fromEntries(
      Object.entries(value).map(([key, field]) => [key, VERBATIM.has(key) ? field : mirrorField(key, field)]),
    );
    result.set(other, copy as T);
  }
  return result;
}

function mirrorField(key: string, field: unknown): unknown {
  if (typeof field === 'string') return mirrorName(field);
  if (Array.isArray(field)) {
    if (key === 'offset') return [-(field[0] as number), field[1], field[2]];
    return field.map((item: unknown) => mirrorField(key, item));
  }
  if (typeof field === 'object' && field !== null) {
    return Object.fromEntries(Object.entries(field).map(([name, value]) => [name, mirrorField(name, value)]));
  }
  // 左右腿错开半个周期。
  if (key === 'phase' && typeof field === 'number') return (field + 0.5) % 1;
  return field;
}
