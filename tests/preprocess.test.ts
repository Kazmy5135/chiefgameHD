import { describe, expect, it } from 'vitest';
import { preprocess, shaderKey } from '../src/engine/gpu/preprocess.ts';

const reader = (files: Record<string, string>) => (path: string) => files[path];

describe('preprocess', () => {
  it('同一文件只展开一次，并记下每行的来源', () => {
    const files = { a: '#include "b"\n#include "b"\nmain', b: 'shared' };
    const { code, origins } = preprocess({ path: 'a' }, reader(files));
    expect(code).toBe('shared\nmain');
    expect(origins).toEqual([
      { file: 'b', line: 1 },
      { file: 'a', line: 3 },
    ]);
  });

  it('按 define 选分支，支持取反和嵌套', () => {
    const source = ['#if A', 'a', '#if !B', 'not b', '#else', 'b', '#endif', '#endif'].join('\n');
    const run = (defines: Record<string, boolean>): string =>
      preprocess({ path: 'x', defines }, reader({ x: source })).code;
    expect(run({ A: true, B: true })).toBe('a\nb');
    expect(run({ A: true })).toBe('a\nnot b');
    expect(run({})).toBe('');
  });

  it('不会展开没选中的分支里的 include', () => {
    expect(preprocess({ path: 'x' }, reader({ x: '#if A\n#include "missing"\n#endif\nok' })).code).toBe('ok');
  });

  it('按整词替换 define，include 可以用 define 指路径', () => {
    const files = { x: '#include MODEL\nlet n = COUNT; let COUNTER = 1;', m: 'model' };
    const { code } = preprocess({ path: 'x', defines: { MODEL: 'm', COUNT: 4 } }, reader(files));
    expect(code).toBe('model\nlet n = 4; let COUNTER = 1;');
  });

  it('缺文件和不配对的条件会指出位置', () => {
    expect(() => preprocess({ path: 'x' }, reader({ x: '\n#include "gone"' }))).toThrow('gone（引用自 x:2）');
    expect(() => preprocess({ path: 'x' }, reader({ x: '#if A' }))).toThrow('没有配 #endif');
  });

  it('变体标识与 define 的书写顺序无关', () => {
    expect(shaderKey({ path: 'x', defines: { A: 1, B: 2 } })).toBe(
      shaderKey({ path: 'x', defines: { B: 2, A: 1 } }),
    );
  });
});
