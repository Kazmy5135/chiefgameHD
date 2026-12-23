import {
  preprocess,
  shaderKey,
  type Defines,
  type PreprocessedShader,
  type ShaderRef,
} from './preprocess.ts';
import { reflect, type ShaderReflection } from './reflect.ts';

/** 编译好的一个着色器变体。 */
export interface Program {
  readonly key: string;
  readonly ref: ShaderRef;
  readonly module: GPUShaderModule;
  readonly source: PreprocessedShader;
  readonly reflection: ShaderReflection;
}

/** 全部 WGSL 源文件、编译结果，以及热更新。 */
export class ShaderLibrary {
  /** 对所有着色器生效的 define，插件的着色器钩子写在这里。初始化期间设好，之后不再改。 */
  readonly globals: Record<string, string> = {};
  private readonly device: GPUDevice;
  private readonly sources: Map<string, string>;
  private readonly programs = new Map<string, Program>();
  private readonly listeners = new Set<() => void>();

  constructor(device: GPUDevice, sources: ReadonlyMap<string, string>) {
    this.device = device;
    this.sources = new Map(sources);
  }

  program(ref: ShaderRef): Program {
    const key = shaderKey(ref);
    const known = this.programs.get(key);
    if (known) return known;
    const program = this.compile(ref, this.sources);
    this.programs.set(key, program);
    void reportErrors(program);
    return program;
  }

  /** 有着色器更新时调用；管线缓存据此清空。 */
  onReload(listener: () => void): void {
    this.listeners.add(listener);
  }

  /** 换上新源码。受影响的变体先全部试编译，有一个出错就保留旧的，画面不会黑掉。 */
  async update(changes: ReadonlyMap<string, string>): Promise<boolean> {
    const next = new Map([...this.sources, ...changes]);
    const affected = [...this.programs.values()].filter((program) =>
      [...changes.keys()].some((path) => program.source.files.has(path)),
    );
    this.device.pushErrorScope('validation');
    let compiled: Program[];
    try {
      compiled = affected.map((program) => this.compile(program.ref, next));
    } catch (error) {
      console.error('[shader]', error);
      return false;
    } finally {
      void this.device.popErrorScope();
    }
    const results = await Promise.all(compiled.map(reportErrors));
    if (results.some((ok) => !ok)) return false;

    for (const [path, source] of changes) this.sources.set(path, source);
    for (const program of compiled) this.programs.set(program.key, program);
    for (const listener of this.listeners) listener();
    return true;
  }

  /** 源文件和 define 都一样、什么都还没编译的另一份。 */
  fork(): ShaderLibrary {
    const copy = new ShaderLibrary(this.device, this.sources);
    Object.assign(copy.globals, this.globals);
    return copy;
  }

  /** 编译过的变体一共用到了哪些源文件。 */
  get usedFiles(): ReadonlySet<string> {
    return new Set([...this.programs.values()].flatMap(({ source }) => [...source.files]));
  }

  /** 等所有已用到的变体编译完，返回错误清单。 */
  async collectErrors(): Promise<string[]> {
    const lists = await Promise.all([...this.programs.values()].map(compileErrors));
    return lists.flat();
  }

  private compile(ref: ShaderRef, sources: ReadonlyMap<string, string>): Program {
    const defines: Defines = { ...this.globals, ...ref.defines };
    const source = preprocess({ path: ref.path, defines }, (path) => sources.get(path));
    const module = this.device.createShaderModule({ label: ref.path, code: source.code });
    return { key: shaderKey(ref), ref, module, source, reflection: reflect(source.code) };
  }
}

async function compileErrors(program: Program): Promise<string[]> {
  const { messages } = await program.module.getCompilationInfo();
  return messages
    .filter((message) => message.type === 'error')
    .map((message) => {
      const origin = program.source.origins[message.lineNum - 1];
      const where = origin ? `${origin.file}:${origin.line}` : program.ref.path;
      return `${where} ${message.message}（变体 ${program.key}）`;
    });
}

async function reportErrors(program: Program): Promise<boolean> {
  const errors = await compileErrors(program);
  for (const error of errors) console.error('[shader]', error);
  return errors.length === 0;
}
