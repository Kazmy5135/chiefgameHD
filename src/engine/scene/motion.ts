/** 出现以来动没动过。new 是还没算过位置；动过一次就一直算会动的。 */
export type Motion = 'new' | 'still' | 'moved';

/** 当前帧的矩阵算好后调用。第一次出现时把上一帧补成当前位置，免得算出一段假的运动。 */
export function nextMotion(motion: Motion, previous: Float32Array, current: Float32Array): Motion {
  if (motion === 'new') {
    previous.set(current);
    return 'still';
  }
  if (motion === 'moved') return motion;
  return current.every((value, i) => value === previous[i]) ? 'still' : 'moved';
}
