import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ContentLibrary } from '../src/engine/content/contentLibrary.ts';
import { InputHasher, type Inputs } from '../tools/lib/checkInputs.ts';
import { PassedChecks } from '../tools/lib/passedChecks.ts';

const BEFORE = { 'scenes/a': { fog: 1 }, 'effects/steam': { size: 1 }, 'creatures/crab': { legs: 8 } };
const USED = {
  content: ['scenes/a'],
  listings: ['effects/'],
  shaders: ['engine/shaders/frame.wgsl'],
};

let directory: string;
let passed: PassedChecks;
beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'passed-checks-'));
  passed = new PassedChecks(directory);
});
afterEach(() => rmSync(directory, { recursive: true }));

const hasher = (files: object): InputHasher =>
  new InputHasher(new ContentLibrary(new Map(Object.entries(files))));
const record = (inputs: Inputs, time = Date.now()): void =>
  passed.add('scene', { inputs, report: ['正常'], where: 'here', time });

it.each([
  ['什么都没变', BEFORE, true],
  ['改了场景没用到的配置', { ...BEFORE, 'creatures/crab': { legs: 6 } }, true],
  ['改了场景用到的配置', { ...BEFORE, 'scenes/a': { fog: 2 } }, false],
  ['列过的目录里多了一个', { ...BEFORE, 'effects/ink': {} }, false],
  ['用到的配置没了', { 'effects/steam': {} }, false],
])('%s', (_, after, isKnown) => {
  record(hasher(BEFORE).hashAll(USED, [], []));
  expect(passed.find('scene', hasher(after)) !== undefined).toBe(isKnown);
});

it('着色器或代码变了就不认', () => {
  const inputs = hasher(BEFORE).hashAll(USED, [], []);
  for (const name of ['code:', 'shader:engine/shaders/frame.wgsl']) {
    record({ ...inputs, [name]: '别的内容' });
    expect(passed.find('scene', hasher(BEFORE))).toBeUndefined();
  }
});

it('隔了一天的不认，也不留着', () => {
  record({}, Date.now() - 25 * 60 * 60 * 1000);
  expect(passed.find('scene', hasher(BEFORE))).toBeUndefined();
  expect(readdirSync(directory)).toEqual([]);
});
