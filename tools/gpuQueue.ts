/**
 * 看显卡队伍里有谁，调顺序，撤下。例：
 *   pnpm gpu:queue
 *   pnpm gpu:queue --first 12345       让进程 12345 下一个就做
 *   pnpm gpu:queue --withdraw 12345    撤下，那个进程会报错退出
 */
import path from 'node:path';
import { parseArgs } from 'node:util';
import { GPU_LOCK } from './lib/gpuLock.ts';
import type { Ticket } from './lib/waitingLine.ts';

const { values } = parseArgs({ options: { first: { type: 'string' }, withdraw: { type: 'string' } } });
const { line, owners } = GPU_LOCK;

if (values.first) {
  const chosen = findTicket(values.first);
  if (!line.noteOf(chosen)) throw new Error(`进程 ${chosen.pid} 用的是旧版工具，只认排队时的位置，要重新排`);
  line.move(chosen, line.tickets()[0].rank - 1);
}
if (values.withdraw) line.remove(findTicket(values.withdraw));

console.log(owners.length > 0 ? `正在用：进程 ${owners.join('、')}` : '显卡空着');
line.tickets().forEach((ticket, place) => console.log(describe(ticket, place)));

function findTicket(pid: string): Ticket {
  const found = line.tickets().find((ticket) => ticket.pid === Number(pid));
  if (!found) throw new Error(`进程 ${pid} 没在排队`);
  return found;
}

function describe(ticket: Ticket, place: number): string {
  const note = line.noteOf(ticket);
  const head = `${String(place + 1).padStart(3)}  ${ticket.pid}`;
  if (!note) return `${head}  （旧版工具，没写在做什么）`;
  const minutes = Math.round((Date.now() - note.since) / 60_000);
  return `${head}  等了 ${minutes} 分钟  ${path.basename(note.directory)}  ${note.command}`;
}
