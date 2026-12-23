/**
 * 登记一个要排队的活就走，不用挂着命令等：轮到了自己跑，打印的内容和结果写进 output/queue/。例：
 *   pnpm gpu:submit tools/shot.ts --scene scald_eaves --shot 02_rain
 * 记录的最后一行是「结束，退出码 0」就是做完了。它和会话无关，会话停了也照样跑；不要了用 pnpm gpu:queue --withdraw。
 */
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, openSync } from 'node:fs';
import path from 'node:path';

const RECORD = 'GPU_SUBMIT_RECORD';
const command = process.argv.slice(2);
const record = process.env[RECORD];

if (record === undefined) register();
else run(record);

/** 另起一个脱离会话的自己去等。 */
function register(): void {
  if (command.length === 0) throw new Error('要写跑哪个脚本，如 tools/shot.ts --scene scald_eaves');
  const directory = path.resolve('output/queue');
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, `${Date.now()}-${path.basename(command[0], '.ts')}.log`);
  const output = openSync(file, 'a');
  const waiter = spawn(process.execPath, [import.meta.filename, ...command], {
    detached: true,
    windowsHide: true,
    stdio: ['ignore', output, output],
    env: { ...process.env, [RECORD]: file },
  });
  waiter.unref();
  console.log(`登记好了，结果写在 ${file}`);
}

function run(file: string): void {
  const child = spawn(process.execPath, command, { stdio: 'inherit', windowsHide: true });
  child.once('exit', (code) => appendFileSync(file, `结束，退出码 ${code}\n`));
}
