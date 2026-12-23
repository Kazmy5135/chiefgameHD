import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** 票上写的：谁在排、排着做什么。 */
export interface TicketNote {
  readonly directory: string;
  readonly command: string;
  readonly since: number;
}

export interface Ticket {
  readonly file: string;
  /** 小的在前。 */
  readonly rank: number;
  readonly pid: number;
}

/** 现在这个进程的票上该写什么。 */
export function describeProcess(): TicketNote {
  const [, script, ...rest] = process.argv;
  const command = [path.relative(process.cwd(), script), ...rest].join(' ').replaceAll('\\', '/');
  return { directory: process.cwd(), command, since: Date.now() };
}

/**
 * 跨进程的队伍：每人在目录里放一张票，文件名是「排位时刻-进程号」，按排位时刻排先后。
 * 排位时刻可以往前或往后写，让要紧的活排到前面。
 * 一个进程一次只排一个位子。排到哪以目录里的票为准，不记在自己手里：别人改票名就能帮它调位置，删掉票就是撤下它。
 */
export class WaitingLine {
  private readonly directory: string;
  private readonly isAlive: (pid: number) => boolean;

  constructor(directory: string, isAlive: (pid: number) => boolean) {
    this.directory = directory;
    this.isAlive = isAlive;
  }

  /** 从前到后。进程已经没了的顺手清掉。 */
  tickets(): Ticket[] {
    mkdirSync(this.directory, { recursive: true });
    const tickets = readdirSync(this.directory).map((file): Ticket => {
      const [rank, pid] = file.split('-').map(Number);
      return { file, rank, pid };
    });
    for (const ticket of tickets) if (!this.isAlive(ticket.pid)) this.remove(ticket);
    return tickets
      .filter(({ pid }) => this.isAlive(pid))
      .toSorted((a, b) => a.rank - b.rank || a.pid - b.pid);
  }

  /** 站进去。同一个目录里排着同样的命令时，旧的那个撤下，只做最新的。 */
  join(rank: number, note: TicketNote, pid = process.pid): void {
    for (const ticket of this.tickets()) {
      const other = this.noteOf(ticket);
      if (other?.directory === note.directory && other.command === note.command) this.remove(ticket);
    }
    writeFileSync(path.join(this.directory, `${rank}-${pid}`), JSON.stringify(note));
  }

  leave(pid = process.pid): void {
    for (const ticket of this.tickets()) if (ticket.pid === pid) this.remove(ticket);
  }

  /** 前面还有几个；票被撤了就是 undefined。 */
  countAhead(pid = process.pid): number | undefined {
    const place = this.tickets().findIndex((ticket) => ticket.pid === pid);
    return place < 0 ? undefined : place;
  }

  /** 旧版本工具留下的票是空的，返回 undefined。 */
  noteOf({ file }: Ticket): TicketNote | undefined {
    try {
      return JSON.parse(readFileSync(path.join(this.directory, file), 'utf8')) as TicketNote;
    } catch {
      return undefined;
    }
  }

  move({ file, pid }: Ticket, rank: number): void {
    renameSync(path.join(this.directory, file), path.join(this.directory, `${rank}-${pid}`));
  }

  remove({ file }: Ticket): void {
    rmSync(path.join(this.directory, file), { force: true });
  }
}
