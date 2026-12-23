import { parentPort } from 'node:worker_threads';
import { encodeBc5 } from './bc5.ts';
import { encodeBc7 } from './bc7.ts';

/** 一条横带；宽高都是 4 的倍数。 */
export interface EncodeJob {
  readonly pixels: Float32Array;
  readonly width: number;
  readonly height: number;
  readonly isNormal: boolean;
}

parentPort!.on('message', ({ pixels, width, height, isNormal }: EncodeJob) => {
  parentPort!.postMessage((isNormal ? encodeBc5 : encodeBc7)(pixels, width, height));
});
