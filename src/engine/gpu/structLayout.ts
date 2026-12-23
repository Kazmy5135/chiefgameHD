/** WGSL 结构体的内存布局，以及按成员名写入数据的缓冲。 */
export interface StructMember {
  readonly name: string;
  readonly type: string;
}

type Scalar = 'f32' | 'u32' | 'i32';

export interface StructField extends StructMember {
  readonly scalar: Scalar;
  readonly offset: number;
  readonly size: number;
}

export interface StructLayout {
  readonly name: string;
  readonly size: number;
  readonly align: number;
  readonly fields: ReadonlyMap<string, StructField>;
}

export type UniformValue = number | ArrayLike<number>;
export type UniformValues = Readonly<Record<string, UniformValue>>;

interface TypeLayout {
  readonly size: number;
  readonly align: number;
}

const SCALAR_SUFFIX: Readonly<Record<string, Scalar>> = { f: 'f32', u: 'u32', i: 'i32' };

export function roundUp(value: number, multiple: number): number {
  return Math.ceil(value / multiple) * multiple;
}

export function layoutStruct(
  name: string,
  members: readonly StructMember[],
  struct: (name: string) => StructLayout,
  constants: ReadonlyMap<string, number>,
): StructLayout {
  const fields = new Map<string, StructField>();
  let offset = 0;
  let align = 4;
  for (const member of members) {
    const type = layoutType(member.type, struct, constants);
    offset = roundUp(offset, type.align);
    fields.set(member.name, { ...member, scalar: scalarKind(member.type), offset, size: type.size });
    offset += type.size;
    align = Math.max(align, type.align);
  }
  return { name, size: roundUp(offset, align), align, fields };
}

function layoutType(
  type: string,
  struct: (name: string) => StructLayout,
  constants: ReadonlyMap<string, number>,
): TypeLayout {
  if (/^[fui]32$/.test(type)) return { size: 4, align: 4 };
  const vector = /^vec([234])/.exec(type);
  if (vector) return layoutVector(Number(vector[1]));
  const matrix = /^mat([234])x([234])/.exec(type);
  if (matrix) {
    const column = layoutVector(Number(matrix[2]));
    return { size: Number(matrix[1]) * roundUp(column.size, column.align), align: column.align };
  }
  const array = /^array<\s*(.+?)\s*,\s*(\w+)\s*>$/.exec(type);
  if (array) {
    const element = layoutType(array[1], struct, constants);
    const count = constants.get(array[2]) ?? Number(array[2]);
    if (!Number.isInteger(count)) throw new Error(`数组长度 ${array[2]} 不是整数常量`);
    return { size: count * roundUp(element.size, element.align), align: element.align };
  }
  return struct(type);
}

function layoutVector(components: number): TypeLayout {
  return { size: components * 4, align: components === 2 ? 8 : 16 };
}

/** 成员的标量类型决定按浮点还是整数写入。 */
function scalarKind(type: string): Scalar {
  const scalar =
    /\b([fui])32\b/.exec(type)?.[1] ?? /^(?:array<\s*)?(?:vec\d|mat\dx\d)([fui])/.exec(type)?.[1];
  return SCALAR_SUFFIX[scalar ?? 'f'];
}

/** 与某个 WGSL 结构体一一对应的 CPU 侧缓冲。写错成员名、长度超出会立刻报错。 */
export class StructBuffer {
  readonly bytes: ArrayBuffer;
  readonly layout: StructLayout;
  private readonly views: { f32: Float32Array; u32: Uint32Array; i32: Int32Array };

  constructor(layout: StructLayout, count = 1) {
    this.layout = layout;
    this.bytes = new ArrayBuffer(layout.size * count);
    this.views = {
      f32: new Float32Array(this.bytes),
      u32: new Uint32Array(this.bytes),
      i32: new Int32Array(this.bytes),
    };
  }

  set(name: string, value: UniformValue, index = 0): this {
    const field = this.layout.fields.get(name);
    if (!field) throw new Error(`结构体 ${this.layout.name} 没有成员 ${name}`);
    const view = this.views[field.scalar];
    const start = (index * this.layout.size + field.offset) / 4;
    if (typeof value === 'number') {
      view[start] = value;
      return this;
    }
    if (value.length * 4 > field.size) {
      throw new Error(`${this.layout.name}.${name} 放得下 ${field.size / 4} 个数，给了 ${value.length} 个`);
    }
    view.set(value, start);
    return this;
  }

  clear(): this {
    this.views.u32.fill(0);
    return this;
  }

  setAll(values: UniformValues, index = 0): this {
    for (const [name, value] of Object.entries(values)) this.set(name, value, index);
    return this;
  }
}
