import type { CreateGameUi } from '#game';

/** 标题、战斗界面、暂停、结账。先放一行字，能推门、能重来就行，等界面那边换上正式的。 */
export const createGameUi: CreateGameUi = (host, controls) => {
  const panel = document.createElement('button');
  panel.style.cssText =
    'position:absolute;left:24px;bottom:24px;padding:12px;white-space:pre;text-align:left';
  panel.addEventListener('click', () => {
    const { mode } = controls.state;
    if (mode !== 'settled') void document.querySelector('canvas')?.requestPointerLock();
    if (mode === 'title') controls.start();
    else if (mode === 'paused') controls.resume();
    else if (mode === 'settled') void controls.restart();
  });
  host.append(panel);
  return { refresh: () => (panel.textContent = describe(controls.state)) };
};

function describe({
  mode,
  objective,
  hunter,
  timeLeft,
  prompt,
  settlement,
}: Parameters<CreateGameUi>[1]['state']): string {
  if (mode === 'title') return '推门进去';
  if (mode === 'paused') return '停着。点这里接着玩';
  if (settlement) return `${settlement.outcome} ${settlement.total} 块。点这里再来一趟`;
  const hint = prompt ? `\nE ${prompt.verb}` : '';
  return `血 ${Math.ceil(hunter.health)}，剩 ${Math.ceil(timeLeft)} 秒\n${objective}${hint}`;
}
