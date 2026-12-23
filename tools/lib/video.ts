import { type ChildProcessByStdio, spawn } from 'node:child_process';
import { once } from 'node:events';
import type { Writable } from 'node:stream';
import sharp from 'sharp';

const SHEET_COLUMNS = 3;
const SHEET_CELLS = 9;
const SHEET_CELL_WIDTH = 640;

export interface VideoOptions {
  /** 不带扩展名；写出 `<name>.mp4` 和从头到尾等间隔取帧的 `<name>_sheet.png`。 */
  readonly name: string;
  readonly framesPerSecond: number;
  readonly totalFrames: number;
}

/** 一帧帧收 JPEG，边收边压成视频，不落中间文件。需要 ffmpeg。 */
export class VideoWriter {
  private readonly options: VideoOptions;
  private readonly encoder: ChildProcessByStdio<Writable, null, null>;
  private readonly finished: Promise<unknown[]>;
  private readonly kept: Buffer[] = [];
  private count = 0;

  constructor(options: VideoOptions) {
    this.options = options;
    this.encoder = spawnEncoder(`${options.name}.mp4`, options.framesPerSecond);
    this.finished = once(this.encoder, 'close');
  }

  /** image 是页面里 `canvas.toDataURL('image/jpeg')` 的结果。 */
  async write(image: string): Promise<void> {
    const frame = Buffer.from(image.slice(image.indexOf(',') + 1), 'base64');
    if (this.count++ % Math.ceil(this.options.totalFrames / SHEET_CELLS) === 0) this.kept.push(frame);
    if (!this.encoder.stdin.write(frame)) await once(this.encoder.stdin, 'drain');
  }

  /** 收尾，返回写出的文件。 */
  async finish(): Promise<string[]> {
    this.encoder.stdin.end();
    const [code] = await this.finished;
    if (code !== 0) throw new Error(`ffmpeg 退出码 ${String(code)}`);
    const { name } = this.options;
    await writeContactSheet(`${name}_sheet.png`, this.kept);
    return [`${name}.mp4`, `${name}_sheet.png`];
  }
}

function spawnEncoder(file: string, framesPerSecond: number): ChildProcessByStdio<Writable, null, null> {
  const input = ['-f', 'image2pipe', '-framerate', String(framesPerSecond), '-c:v', 'mjpeg', '-i', '-'];
  const output = ['-c:v', 'libx264', '-crf', '17', '-preset', 'fast', '-threads', '4', '-pix_fmt', 'yuv420p'];
  return spawn('ffmpeg', ['-loglevel', 'error', '-y', ...input, ...output, file], {
    stdio: ['pipe', 'inherit', 'inherit'],
  });
}

async function writeContactSheet(file: string, frames: readonly Buffer[]): Promise<void> {
  const cells = await Promise.all(
    frames.map((frame) =>
      sharp(frame).resize({ width: SHEET_CELL_WIDTH }).toBuffer({ resolveWithObject: true }),
    ),
  );
  const cellHeight = cells[0].info.height;
  const rows = Math.ceil(cells.length / SHEET_COLUMNS);
  const background = '#000';
  await sharp({
    create: { width: SHEET_CELL_WIDTH * SHEET_COLUMNS, height: cellHeight * rows, channels: 3, background },
  })
    .composite(
      cells.map(({ data }, i) => ({
        input: data,
        left: (i % SHEET_COLUMNS) * SHEET_CELL_WIDTH,
        top: Math.floor(i / SHEET_COLUMNS) * cellHeight,
      })),
    )
    .png()
    .toFile(file);
}
