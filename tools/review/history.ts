import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import prettier from 'prettier';
import { z } from 'zod';
import type { Comparison } from '../compare/compareImages.ts';
import { ROOT } from '../lib/paths.ts';

const score = z.strictObject({
  colorDifference: z.number(),
  blockDifference: z.number(),
  similarity: z.number(),
  /** 取样点色差的平均；没有取样点的机位不写。 */
  sampleDifference: z.number().optional(),
});
export type Score = z.output<typeof score>;

const entry = z.strictObject({
  date: z.string(),
  commit: z.string(),
  note: z.string(),
  quality: z.string(),
  shots: z.record(z.string(), score),
});
export type HistoryEntry = z.output<typeof entry>;

const history = z.array(entry);

/** 分数进仓库，图不进。 */
const historyFile = (scene: string): string => path.join(ROOT, 'docs/progress', `${scene}.json`);

export async function readHistory(scene: string): Promise<HistoryEntry[]> {
  try {
    return history.parse(JSON.parse(await readFile(historyFile(scene), 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export async function appendHistory(scene: string, added: HistoryEntry): Promise<void> {
  const file = historyFile(scene);
  const text = JSON.stringify([...(await readHistory(scene)), added]);
  const options = await prettier.resolveConfig(file);
  await writeFile(file, await prettier.format(text, { ...options, parser: 'json' }));
}

export function toScore(comparison: Comparison): Score {
  const { samples } = comparison;
  const total = samples.reduce((sum, { difference }) => sum + difference, 0);
  return {
    colorDifference: round(comparison.colorDifference, 2),
    blockDifference: round(comparison.blockDifference, 2),
    similarity: round(comparison.similarity, 4),
    ...(samples.length > 0 && { sampleDifference: round(total / samples.length, 2) }),
  };
}

function round(value: number, digits: number): number {
  return Number(value.toFixed(digits));
}
