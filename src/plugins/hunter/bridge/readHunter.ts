import type { GameState } from '#game';
import type { Vec3 } from '../../creatures/kit.ts';
import type { HunterState } from '../hunterState.ts';

type Playing = GameState['hunter'];

/** 干活时用哪个姿势。 */
const WORK = { carve: 'carve', valve: 'valve', wind: 'cable' } as const;
/** 手轮上两只手离正中多远，米；来回拧多少，弧度；一个来回多久，秒。 */
const WHEEL = { radius: 0.2, sway: 0.5, period: 1.4 };

/** 玩法的状态换成动作要知道的那几样。 */
export function readHunter({ hunter, sky }: GameState, time: number): HunterState {
  const { action, aim, lookAt } = hunter;
  const isDone = action.name === 'none';
  return {
    position: [...hunter.position],
    yaw: hunter.facing,
    velocity: [...hunter.velocity],
    action: isDone ? undefined : { name: action.name, time: action.elapsed, serial: action.id },
    posture: postureOf(hunter),
    wet: hunter.isScalded || (sky.stage === 'rain' && !hunter.isSheltered) ? 1 : 0,
    tired: hunter.fatigue,
    focus: lookAt && [...lookAt],
    aimPitch: aim.pitch,
    hookOut: hunter.hook.phase !== 'idle',
    handles: hunter.work?.kind === 'valve' ? wheel(hunter.work.grip, hunter.facing, time) : {},
  };
}

function postureOf({ work, carrying, isHeld, locomotion }: Playing): string {
  if (isHeld || !locomotion.isGrounded) return 'held';
  if (work) return WORK[work.kind];
  return carrying ? 'carry' : 'free';
}

/** 两只手对着握住手轮，一左一右来回拧。 */
function wheel(
  center: readonly [number, number, number],
  facing: number,
  time: number,
): HunterState['handles'] {
  const angle = Math.sin((time / WHEEL.period) * 2 * Math.PI) * WHEEL.sway;
  const [side, up] = [Math.cos(angle) * WHEEL.radius, Math.sin(angle) * WHEEL.radius];
  const at = (sign: number): Vec3 => [
    center[0] + Math.cos(facing) * side * sign,
    center[1] + up * sign,
    center[2] - Math.sin(facing) * side * sign,
  ];
  return { l: at(1), r: at(-1) };
}
