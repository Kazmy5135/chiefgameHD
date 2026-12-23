/**
 * WGSL 预处理。支持的指令只有这几种，写在行首（可缩进）：
 *   #include "engine/shaders/brdf.wgsl"   路径从 src/ 算起；同一文件只展开一次
 *   #include NAME                         路径由同名 define 给出（材质模型、钩子靠它替换）
 *   #if NAME / #if !NAME / #else / #endif 未定义、false、0 都算假
 * 其余位置出现的 define 名字按整词替换成它的值。
 */
export type DefineValue = string | number | boolean;
export type Defines = Readonly<Record<string, DefineValue>>;

/** 一个着色器变体：文件路径（从 src/ 算起）加一组 define。 */
export interface ShaderRef {
  readonly path: string;
  readonly defines?: Defines;
}

export interface PreprocessedShader {
  readonly code: string;
  /** 展开后每一行来自哪个文件的哪一行，用来把编译错误指回源文件。 */
  readonly origins: readonly SourceLine[];
  /** 参与展开的全部文件，热更新时据此判断谁受影响。 */
  readonly files: ReadonlySet<string>;
}

export interface SourceLine {
  readonly file: string;
  readonly line: number;
}

export type ReadShader = (path: string) => string | undefined;

const DIRECTIVE = /^\s*#(\w+)\s*(.*?)\s*$/;

export function preprocess(ref: ShaderRef, read: ReadShader): PreprocessedShader {
  const defines = ref.defines ?? {};
  const lines: string[] = [];
  const origins: SourceLine[] = [];
  const files = new Set<string>();
  const substitute = createSubstitution(defines);

  const expand = (path: string, includedFrom: string): void => {
    if (files.has(path)) return;
    const source = read(path);
    if (source === undefined) throw new Error(`找不到着色器 ${path}（引用自 ${includedFrom}）`);
    files.add(path);
    const branches: boolean[] = [];

    source.split(/\r?\n/).forEach((text, index) => {
      const where = `${path}:${index + 1}`;
      const directive = DIRECTIVE.exec(text);
      const active = branches.every(Boolean);
      if (!directive) {
        if (!active) return;
        lines.push(substitute(text));
        origins.push({ file: path, line: index + 1 });
        return;
      }
      const [, keyword, argument] = directive as unknown as [string, string, string];
      switch (keyword) {
        case 'if':
          branches.push(isTruthy(argument, defines));
          break;
        case 'else':
          if (branches.length === 0) throw new Error(`${where} 多余的 #else`);
          branches.push(!branches.pop());
          break;
        case 'endif':
          if (branches.length === 0) throw new Error(`${where} 多余的 #endif`);
          branches.pop();
          break;
        case 'include':
          if (active) expand(resolveInclude(argument, defines, where), where);
          break;
        default:
          throw new Error(`${where} 不认识的指令 #${keyword}`);
      }
    });
    if (branches.length > 0) throw new Error(`${path} 有 #if 没有配 #endif`);
  };

  expand(ref.path, '管线');
  return { code: lines.join('\n'), origins, files };
}

function isTruthy(expression: string, defines: Defines): boolean {
  const negated = expression.startsWith('!');
  const value = defines[negated ? expression.slice(1).trim() : expression];
  const truthy = value !== undefined && value !== false && value !== 0;
  return truthy !== negated;
}

function resolveInclude(argument: string, defines: Defines, where: string): string {
  if (argument.startsWith('"') && argument.endsWith('"')) return argument.slice(1, -1);
  const path = defines[argument];
  if (typeof path !== 'string') throw new Error(`${where} #include ${argument} 没有对应的 define`);
  return path;
}

function createSubstitution(defines: Defines): (line: string) => string {
  const names = Object.keys(defines);
  if (names.length === 0) return (line) => line;
  const pattern = new RegExp(`\\b(${names.join('|')})\\b`, 'g');
  return (line) => line.replace(pattern, (name) => String(defines[name]));
}

/** 变体的稳定标识，用作缓存键。 */
export function shaderKey(ref: ShaderRef): string {
  const entries = Object.entries(ref.defines ?? {}).sort(([a], [b]) => (a < b ? -1 : 1));
  return `${ref.path}?${entries.map(([k, v]) => `${k}=${String(v)}`).join('&')}`;
}
