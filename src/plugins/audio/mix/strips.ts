import type { BusName, Cue } from '../config.ts';
import type { Desk } from './desk.ts';

type Point = ArrayLike<number>;

/** 每远一截，高频被雾和水汽吃掉的截止频率降到 1/e，米。 */
const HAZE = 38;
const HAZE_STARTS = 8;
const CLEAR = 20000;
/** 两只耳朵认前后左右的那一套最费，左右音量差就够了。 */
const PANNING: PanningModelType = 'equalpower';

/** 一声走的一条路：雾 → 音量 → 位置 → 总线。不分远近的只有音量。 */
export interface Strip {
  readonly entry: AudioNode;
  readonly level: GainNode;
  readonly haze: BiquadFilterNode | undefined;
  readonly panner: PannerNode | undefined;
}

export interface Lay {
  readonly cue: Cue;
  readonly gain: number;
  readonly position: Point | undefined;
  readonly distance: number;
}

/** 通道用完收回来再用：现建一套节点要零点几毫秒，打斗时一帧好几声就超了。 */
export class Strips {
  private readonly desk: Desk;
  private readonly idle = new Map<string, Strip[]>();

  constructor(desk: Desk) {
    this.desk = desk;
  }

  take({ cue, gain, position, distance }: Lay): Strip {
    const strip =
      this.shelf(cue.bus, position !== undefined).pop() ?? this.build(cue.bus, position !== undefined);
    const { level, haze, panner } = strip;
    // 上一次收尾时排的渐弱要清掉
    level.gain.cancelScheduledValues(0);
    level.gain.value = gain;
    if (haze)
      haze.frequency.value =
        distance > HAZE_STARTS ? 16000 * Math.exp((HAZE_STARTS - distance) / HAZE) : CLEAR;
    if (panner && position) {
      panner.refDistance = cue.reach;
      moveTo(panner, position);
    }
    return strip;
  }

  giveBack(strip: Strip, bus: BusName): void {
    this.shelf(bus, strip.panner !== undefined).push(strip);
  }

  private shelf(bus: BusName, isPlaced: boolean): Strip[] {
    const key = isPlaced ? bus : `${bus} 居中`;
    let shelf = this.idle.get(key);
    if (!shelf) this.idle.set(key, (shelf = []));
    return shelf;
  }

  private build(bus: BusName, isPlaced: boolean): Strip {
    const { context } = this.desk;
    const level = new GainNode(context);
    if (!isPlaced) {
      level.connect(this.desk.input(bus));
      return { entry: level, level, haze: undefined, panner: undefined };
    }
    const haze = new BiquadFilterNode(context, { type: 'lowpass', frequency: CLEAR, Q: 0.5 });
    const panner = new PannerNode(context, {
      panningModel: PANNING,
      distanceModel: 'inverse',
      rolloffFactor: 1,
    });
    haze.connect(level).connect(panner).connect(this.desk.input(bus));
    return { entry: haze, level, haze, panner };
  }
}

export function moveTo(panner: PannerNode, position: Point): void {
  panner.positionX.value = position[0];
  panner.positionY.value = position[1];
  panner.positionZ.value = position[2];
}
