/**
 * 写进显存的结构体数组，字段顺序与同名 WGSL 结构体一致。
 * 约定 vec3f 后面必须紧跟一个标量，这样不会有看不见的空隙；与 WGSL 是否对得上由单元测试核对。
 */
export type FieldType = 'f32' | 'u32' | 'vec2f' | 'vec3f' | 'vec4f' | 'curves';

const COMPONENTS: Readonly<Record<FieldType, number>> = {
  f32: 1,
  u32: 1,
  vec2f: 2,
  vec3f: 3,
  vec4f: 4,
  curves: 64,
};

export type RecordFields = Readonly<Record<string, FieldType>>;
type RecordValues<F extends RecordFields> = Readonly<Record<keyof F, number | ArrayLike<number>>>;

export class RecordLayout<F extends RecordFields> {
  readonly name: string;
  /** 每条记录多少字节。 */
  readonly stride: number;
  readonly offsets: ReadonlyMap<keyof F, number>;
  private readonly fields: F;

  constructor(name: string, fields: F) {
    this.name = name;
    this.fields = fields;
    const offsets = new Map<keyof F, number>();
    let words = 0;
    let align = 1;
    for (const [field, type] of Object.entries(fields)) {
      const size = COMPONENTS[type];
      const fieldAlign = size >= 3 ? 4 : size;
      if (words % fieldAlign !== 0) throw new Error(`${name}.${field} 前面有空隙，调一下字段顺序`);
      offsets.set(field, words * 4);
      words += size;
      align = Math.max(align, fieldAlign);
    }
    this.offsets = offsets;
    this.stride = Math.ceil(words / align) * align * 4;
  }

  /** 把一条记录写到 target 里从 byteOffset 开始的位置。 */
  write(target: ArrayBuffer, byteOffset: number, values: RecordValues<F>): void {
    const floats = new Float32Array(target);
    const integers = new Uint32Array(target);
    for (const [field, offset] of this.offsets) {
      const value = values[field];
      const view = this.fields[field] === 'u32' ? integers : floats;
      const start = (byteOffset + offset) / 4;
      if (typeof value === 'number') view[start] = value;
      else view.set(value, start);
    }
  }
}
