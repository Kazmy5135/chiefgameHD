/**
 * 从 WGSL 里读出绑定、结构体和入口，让 TypeScript 按名字绑定资源，不用手抄一份布局。
 * 只认本项目规范里的写法：属性写成 `@group(g) @binding(b) var<...> name : type;`，
 * 数组长度用整数字面量或模块级 `const NAME = 整数;`。
 */
import { layoutStruct, type StructLayout, type StructMember } from './structLayout.ts';

export interface ShaderBinding {
  readonly group: number;
  readonly binding: number;
  readonly name: string;
  /** `uniform`、`storage`；纹理和采样器为空。 */
  readonly space: '' | 'uniform' | 'storage';
  readonly access: 'read' | 'write' | 'read_write';
  readonly type: string;
  /** 贴图只用 textureLoad 逐点读，从不过滤；这种绑定也能接不可过滤的格式（rg16snorm）。 */
  readonly isLoadOnly: boolean;
}

export interface ShaderEntry {
  readonly stage: 'vertex' | 'fragment' | 'compute';
  /** 只对 compute 有意义，其余为 [1, 1, 1]。 */
  readonly workgroupSize: readonly [number, number, number];
}

export interface ShaderReflection {
  readonly bindings: readonly ShaderBinding[];
  readonly entries: ReadonlyMap<string, ShaderEntry>;
  /** 按需计算某个结构体的内存布局。 */
  struct(name: string): StructLayout;
}

export function reflect(code: string): ShaderReflection {
  const source = stripComments(code);
  const constants = parseConstants(source);
  const structs = parseStructs(source);
  const layouts = new Map<string, StructLayout>();

  const struct = (name: string): StructLayout => {
    const known = layouts.get(name);
    if (known) return known;
    const members = structs.get(name);
    if (!members) throw new Error(`WGSL 里没有结构体 ${name}`);
    const layout = layoutStruct(name, members, struct, constants);
    layouts.set(name, layout);
    return layout;
  };

  return { bindings: parseBindings(source), entries: parseEntries(source, constants), struct };
}

function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '');
}

function parseConstants(source: string): Map<string, number> {
  const constants = new Map<string, number>();
  for (const [, name, value] of source.matchAll(/\bconst\s+(\w+)\s*(?::\s*\w+\s*)?=\s*(\d+)[ui]?\s*;/g)) {
    constants.set(name, Number(value));
  }
  return constants;
}

function parseStructs(source: string): Map<string, StructMember[]> {
  const structs = new Map<string, StructMember[]>();
  for (const [, name, body] of source.matchAll(/\bstruct\s+(\w+)\s*\{([^}]*)\}/g)) {
    const members = splitTopLevel(body).map((field) => {
      const [declaration, ...type] = field.replace(/@\w+(\([^)]*\))?/g, '').split(':');
      return { name: declaration.trim(), type: type.join(':').trim() };
    });
    structs.set(name, members);
  }
  return structs;
}

/** 按逗号切开，但不切尖括号里的逗号（`array<vec4f, 4>`）。 */
function splitTopLevel(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of body) {
    if (char === '<') depth++;
    if (char === '>') depth--;
    if (char === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else current += char;
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

function parseBindings(source: string): ShaderBinding[] {
  const pattern = /@group\((\d+)\)\s*@binding\((\d+)\)\s*var\s*(?:<([^>]*)>)?\s*(\w+)\s*:\s*([^;]+);/g;
  return [...source.matchAll(pattern)].map(([, group, binding, qualifier = '', name, type]) => {
    const [space = '', access = 'read'] = qualifier.split(',').map((part) => part.trim());
    return {
      group: Number(group),
      binding: Number(binding),
      name,
      space: space as ShaderBinding['space'],
      access: (type.startsWith('texture_storage') ? storageAccess(type) : access) as ShaderBinding['access'],
      type: type.trim(),
      isLoadOnly: isLoadOnly(source, name),
    };
  });
}

/** 除了声明，名字只出现在逐点读取和查询尺寸的函数里。 */
function isLoadOnly(source: string, name: string): boolean {
  const uses = source.match(new RegExp(`\\b${name}\\b`, 'g'))?.length ?? 0;
  const query = `\\b(?:textureLoad|textureDimensions|textureNumLevels|textureNumLayers)\\(\\s*${name}\\b`;
  const loads = source.match(new RegExp(query, 'g'))?.length ?? 0;
  return uses === loads + 1;
}

function storageAccess(type: string): string {
  return /,\s*(\w+)\s*>/.exec(type)?.[1] ?? 'write';
}

function parseEntries(source: string, constants: ReadonlyMap<string, number>): Map<string, ShaderEntry> {
  const entries = new Map<string, ShaderEntry>();
  const pattern = /@(vertex|fragment|compute)\b(?:\s*@workgroup_size\(([^)]*)\))?\s*fn\s+(\w+)/g;
  for (const [, stage, size = '1', name] of source.matchAll(pattern)) {
    const [x = 1, y = 1, z = 1] = size
      .split(',')
      .filter((part) => part.trim())
      .map((part) => constants.get(part.trim()) ?? parseInt(part, 10));
    entries.set(name, { stage: stage as ShaderEntry['stage'], workgroupSize: [x, y, z] });
  }
  return entries;
}
