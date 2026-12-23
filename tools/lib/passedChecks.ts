import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Inputs } from './checkInputs.ts';

/** 过了这么久就重查一次：显卡驱动和浏览器会自己升级。 */
const EXPIRES_MS = 24 * 60 * 60 * 1000;

/** 一次通过的检查：当时的输入，和当时打印的结果。 */
export interface PassedCheck {
  readonly inputs: Inputs;
  readonly report: readonly string[];
  /** 在哪个工作树里跑的。 */
  readonly where: string;
  readonly time: number;
}

/** 本机各工作树共用的通过记录。输入一个都没变的检查不必重跑。 */
export class PassedChecks {
  private readonly directory: string;

  constructor(directory = path.join(tmpdir(), 'chiefgame-passed')) {
    this.directory = directory;
    mkdirSync(directory, { recursive: true });
  }

  /** 找一条输入和现在完全相同的记录。now 给出某个输入现在的摘要。 */
  find(id: string, now: { hash(input: string): string }): PassedCheck | undefined {
    return this.read(id).find(({ inputs }) =>
      Object.entries(inputs).every(([input, then]) => now.hash(input) === then),
    );
  }

  add(id: string, pass: PassedCheck): void {
    writeFileSync(path.join(this.directory, `${id}-${pass.time}.json`), JSON.stringify(pass));
  }

  /** 新的在前；过期的顺手删掉。 */
  private read(id: string): PassedCheck[] {
    const passes: PassedCheck[] = [];
    for (const file of readdirSync(this.directory).filter((file) => file.startsWith(`${id}-`))) {
      const full = path.join(this.directory, file);
      const time = Number(file.slice(id.length + 1, -'.json'.length));
      if (Date.now() - time > EXPIRES_MS) rmSync(full, { force: true });
      else passes.push(JSON.parse(readFileSync(full, 'utf8')) as PassedCheck);
    }
    return passes.sort((a, b) => b.time - a.time);
  }
}
