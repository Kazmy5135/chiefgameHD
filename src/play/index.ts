import type { Plugin, PluginContext, System } from '#engine';
import { Pilot } from './pilot.ts';
import { PlaySession } from './session.ts';

export { EyeCamera, type HunterCamera, ShoulderCamera } from './camera/shoulderCamera.ts';
export { Controls, type HunterIntent, PITCH_RANGE, type Press } from './hunter/intent.ts';
export { Pilot };
export { PlaySession } from './session.ts';

/** 玩法接进引擎：排在怪物后面走，怪这一步打中了人，这一步就扣血。 */
export class PlayPlugin implements Plugin {
  readonly name = 'play';
  private readonly level: string;
  private created: PlaySession | undefined;

  /** level 是 content/ 下的关卡配置，如 `play/scald_eaves`。 */
  constructor(level: string) {
    this.level = level;
  }

  get session(): PlaySession {
    if (!this.created) throw new Error('玩法插件还没装上');
    return this.created;
  }

  setup(context: PluginContext): void {
    const session = new PlaySession(context, context.content, this.level);
    this.created = session;
    const system: System = {
      name: 'play.step',
      phase: 'fixed',
      update: (step) => {
        if (!session.isReady) return;
        session.step(step);
      },
    };
    context.systems.add(system);
  }
}
