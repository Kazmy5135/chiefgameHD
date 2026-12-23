import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** 跨进程的队伍：每人在目录里放一张票，文件名是「到达时刻-进程号」，按名字排就是先后。 */
export class WaitingLine {
  private readonly directory: string;
  private readonly isAlive: (pid: number) => boolean;
  private ticket = '';

  constructor(directory: string, isAlive: (pid: number) => boolean) {
    this.directory = directory;
    this.isAlive = isAlive;
  }

  /** 站到队尾，返回离队用的函数。 */
  join(pid = process.pid, arrived = Date.now()): () => void {
    mkdirSync(this.directory, { recursive: true });
    this.ticket = `${arrived}-${pid}`;
    const file = path.join(this.directory, this.ticket);
    writeFileSync(file, '');
    return () => rmSync(file, { force: true });
  }

  /** 前面还有几个。进程已经没了的顺手清掉。 */
  countAhead(): number {
    const ahead = readdirSync(this.directory).filter((ticket) => ticket < this.ticket);
    const gone = ahead.filter((ticket) => !this.isAlive(Number(ticket.split('-')[1])));
    for (const ticket of gone) rmSync(path.join(this.directory, ticket), { force: true });
    return ahead.length - gone.length;
  }
}
