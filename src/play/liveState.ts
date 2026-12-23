import type { GameState, Settlement } from '#game';
import type { Parts, PlaySession } from './session.ts';

/** 把各部件的现状拼成给界面、声音、特效看的那一份；每次读都是现取的。 */
export function liveState(
  session: Pick<PlaySession, 'mode' | 'camera' | 'timeScale'>,
  parts: () => Parts,
  settlement: () => Settlement | undefined,
): GameState {
  return {
    get mode() {
      return session.mode;
    },
    get stage() {
      return parts().director.stage;
    },
    get objective() {
      return parts().director.current;
    },
    get waypoint() {
      return parts().director.waypoint;
    },
    get timeLeft() {
      return parts().director.timeLeft;
    },
    get elapsed() {
      return parts().director.elapsed;
    },
    get deaths() {
      return parts().director.deaths;
    },
    get goods() {
      return parts().cargo.goods;
    },
    get money() {
      return parts().cargo.money;
    },
    get hunter() {
      return parts().control;
    },
    get boss() {
      return parts().boss.state;
    },
    get sky() {
      return parts().sky;
    },
    get prompt() {
      return parts().interactions.prompt;
    },
    get settlement() {
      return settlement();
    },
    get camera() {
      return session.camera;
    },
    get timeScale() {
      return session.timeScale;
    },
  };
}
