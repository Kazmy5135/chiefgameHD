/** 左右互换名字：`leg_l1_femur` ↔ `leg_r1_femur`。中间的部件原样返回。 */
export function mirrorName(name: string): string {
  return name.replace(/_([lr])(?=\d|_|\.|\*|$)/, (_, side: string) => (side === 'l' ? '_r' : '_l'));
}

export function isLeft(name: string): boolean {
  return /_l(?=\d|_|\.|\*|$)/.test(name);
}

/** 不是名字、镜像时原样保留的字段。 */
const VERBATIM = new Set(['type', 'spring', 'kind']);
/** 位置和方向，镜像时 x 反号。 */
const VECTORS = new Set([
  'offset',
  'at',
  'belly',
  'palm',
  'palmDirection',
  'fingerDirection',
  'elbowDirection',
  'facing',
  'direction',
]);

/** 把名字带 `_l` 的条目复制一份到右侧，内部引用的名字一起换；右侧已经写了的不动。 */
export function withRightSide<T extends object>(entries: Readonly<Record<string, T>>): Map<string, T> {
  const result = new Map(Object.entries(entries));
  for (const [name, value] of Object.entries(entries)) {
    const other = mirrorName(name);
    if (!isLeft(name) || result.has(other)) continue;
    result.set(other, mirrorObject(value));
  }
  return result;
}

function mirrorObject<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, mirrorField(key, field)])) as T;
}

function mirrorField(key: string, field: unknown): unknown {
  if (VERBATIM.has(key)) return field;
  if (typeof field === 'string') return mirrorName(field);
  if (Array.isArray(field)) {
    if (VECTORS.has(key)) return [-(field[0] as number), field[1], field[2]];
    return field.map((item: unknown) => mirrorField(key, item));
  }
  if (typeof field === 'object' && field !== null) {
    return Object.fromEntries(Object.entries(field).map(([name, value]) => [name, mirrorField(name, value)]));
  }
  // 左右腿错开半个周期。
  if (key === 'phase' && typeof field === 'number') return (field + 0.5) % 1;
  if (key === 'grip' && typeof field === 'object' && field !== null) return mirrorObject(field);
  return field;
}
