/**
 * 通道：怪物身上每一个能动的量（壳掀多少度、身体低多少米、脚抓不抓地）都是一个带名字的数。
 * 动作数据、呼吸、受击、看向目标都只是往通道上写数，最后统一过弹簧和范围限制再变成骨骼。
 */
export class ChannelLayout {
  readonly names: readonly string[];
  private readonly indices: ReadonlyMap<string, number>;

  constructor(names: readonly string[]) {
    this.names = names;
    this.indices = new Map(names.map((name, index) => [name, index]));
    if (this.indices.size !== names.length) {
      throw new Error(`通道重名：${names.filter((name, i) => names.indexOf(name) !== i).join('、')}`);
    }
  }

  get size(): number {
    return this.names.length;
  }

  has(name: string): boolean {
    return this.indices.has(name);
  }

  indexOf(name: string): number {
    const index = this.indices.get(name);
    if (index === undefined) throw new Error(`没有通道 ${name}，已有：${this.names.join('、')}`);
    return index;
  }

  /** `*` 匹配任意一段，如 `leg_*.grip`。一个都没匹配到就报错，多半是写错了名字。 */
  match(pattern: string): number[] {
    if (!pattern.includes('*')) return [this.indexOf(pattern)];
    const matches = wildcard(pattern);
    const found = this.names.flatMap((name, index) => (matches(name) ? [index] : []));
    if (found.length === 0) throw new Error(`没有通道匹配 ${pattern}`);
    return found;
  }
}

export function wildcard(pattern: string): (name: string) => boolean {
  const source = pattern
    .split('*')
    .map((part) => part.replace(/[.\\^$+?()[\]{}|]/g, '\\$&'))
    .join('.*');
  const expression = new RegExp(`^${source}$`);
  return (name) => expression.test(name);
}
