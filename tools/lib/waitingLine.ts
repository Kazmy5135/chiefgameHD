import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * 跨进程的队伍：每人在目录里放一张票，文件名是「排位时刻-进程号」，按名字排就是先后。
 * 长活把排位时刻往后写，这段时间里来的短活就排在它前面；写多少是固定的，所以谁都不会一直等下去。
 */
export class WaitingLine {
  private readonly directory: string;
  private readonly isAlive: (pid: number) => boolean;
  private readonly ticket: string;

  constructor(directory: string, isAlive: (pid: number) => boolean, rank: number, pid = process.pid) {
    this.directory = directory;
    this.isAlive = isAlive;
    this.ticket = `${rank}-${pid}`;
  }

  /** 站进去，返回离队用的函数。离队后可以再站，排位不变。 */
  join(): () => void {
    mkdirSync(this.directory, { recursive: true });
    const file = path.join(this.directory, this.ticket);
    writeFileSync(file, '');
    return () => rmSync(file, { force: true });
  }

  /** 排位在自己前面的还有几个，自己不在队里也能问。进程已经没了的顺手清掉。 */
  countAhead(): number {
    mkdirSync(this.directory, { recursive: true });
    const ahead = readdirSync(this.directory).filter((ticket) => ticket < this.ticket);
    const gone = ahead.filter((ticket) => !this.isAlive(Number(ticket.split('-')[1])));
    for (const ticket of gone) rmSync(path.join(this.directory, ticket), { force: true });
    return ahead.length - gone.length;
  }
}
