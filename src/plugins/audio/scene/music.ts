import type { GameState } from '#game';
import type { MusicConfig } from '../config.ts';
import type { SoundBank } from '../mix/bank.ts';
import { Bed } from '../mix/bed.ts';
import { SILENT } from '../mix/decibels.ts';
import type { Desk } from '../mix/desk.ts';

/** 音乐进来和退走都慢，秒。 */
const TAVERN_GLIDE = 1.2;
const KING_GLIDE = 2;
/** 几层一起开始，留出一点提前量才对得齐。 */
const LEAD = 0.1;

/** 音乐很少：标题和结账一段，旧王醒着时垫几层，越打越重。 */
export class Music {
  private readonly desk: Desk;
  private readonly config: MusicConfig;
  private readonly tavern: Bed | undefined;
  private readonly king: readonly Bed[];
  private isKingAwake = false;

  constructor(desk: Desk, bank: SoundBank, config: MusicConfig) {
    this.desk = desk;
    this.config = config;
    this.tavern = config.tavern && new Bed(desk, bank, config.tavern.sound, 'music');
    this.king = (config.king?.sounds ?? []).map((sound) => new Bed(desk, bank, sound, 'music'));
  }

  /** 旧王醒了、死了，或者重来了。 */
  setKingAwake(isAwake: boolean): void {
    this.isKingAwake = isAwake;
  }

  update({ mode, boss }: Pick<GameState, 'mode' | 'boss'>): void {
    const { tavern, king } = this.config;
    if (tavern) {
      const isTavern = mode === 'title' || mode === 'settled';
      this.tavern!.set(isTavern ? tavern.gain : SILENT, TAVERN_GLIDE);
    }
    if (!king) return;
    const isFighting = this.isKingAwake && boss !== undefined && mode !== 'title' && mode !== 'settled';
    const levels = isFighting ? king.levels[boss.stage] : undefined;
    if (levels && !this.king.some(({ isPlaying }) => isPlaying)) {
      const when = this.desk.context.currentTime + LEAD;
      for (const bed of this.king) bed.start(when);
    }
    // 没轮到响的几层也一直走着，加进来时才在拍子上
    this.king.forEach((bed, i) => bed.set(levels ? Math.max(levels[i], SILENT + 0.1) : SILENT, KING_GLIDE));
  }

  stop(): void {
    for (const bed of [this.tavern, ...this.king]) bed?.stop();
    this.isKingAwake = false;
  }
}
