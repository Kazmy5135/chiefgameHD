import type { ShaderRef } from '#engine';

/**
 * 列出要检查的着色器变体。文件开头每一行 `// check: NAME=值 NAME=值` 是一种组合；
 * 没写就按不带 define 编译一次。共用文件也单独编译，保证它自己 include 了用到的东西。
 */
export function listShaderVariants(sources: ReadonlyMap<string, string>): ShaderRef[] {
  return [...sources].flatMap(([path, source]) => {
    const lines = [...source.matchAll(/^\/\/ check: (.+)$/gm)];
    if (lines.length === 0) return [{ path }];
    return lines.map(([, assignments]) => ({ path, defines: parseDefines(assignments) }));
  });
}

function parseDefines(assignments: string): Record<string, string | number | boolean> {
  const pairs = assignments
    .trim()
    .split(/\s+/)
    .map((assignment): [string, string | number | boolean] => {
      const [name, value] = assignment.split('=');
      if (value === 'true' || value === 'false') return [name, value === 'true'];
      return [name, /^\d+$/.test(value) ? Number(value) : value];
    });
  return Object.fromEntries(pairs);
}
