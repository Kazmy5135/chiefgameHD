import { type ContentLibrary, triple } from '#engine';
import { z } from 'zod';

/** 声音素材的目录，由 tools/audio/build.py 写出。 */
const bankSchema = z.strictObject({
  /** 每条长带在 public/assets/ 下的路径。 */
  tapes: z.record(z.string(), z.string()),
  sounds: z.record(
    z.string(),
    z.strictObject({
      tape: z.string(),
      loop: z.boolean(),
      /** 几个变化各从第几秒开始、多长。 */
      clips: z.array(z.tuple([z.number(), z.number()])).min(1),
    }),
  ),
});
export type BankIndex = z.output<typeof bankSchema>;

/** 声音走哪条路：outdoors 会被屋檐闷住，effects 是人和怪，interface 不分远近，music 单独调音量。 */
export const BUSES = ['outdoors', 'indoors', 'effects', 'interface', 'music'] as const;
export type BusName = (typeof BUSES)[number];

const cueSchema = z.strictObject({
  /** 从哪几个素材里挑，不写就是同名的那个。 */
  sounds: z.array(z.string()).optional(),
  /** 音量，分贝。素材都调到同样响，轻重全看这里。 */
  gain: z.number().default(0),
  /** 音高每次随机差多少，半音。 */
  pitch: z.number().min(0).default(0.7),
  /** 整体升降多少半音。 */
  transpose: z.number().default(0),
  bus: z.enum(BUSES).default('effects'),
  /** 在几米内是原音量，再远按距离反比变小。 */
  reach: z.number().positive().default(4),
  /** 同时最多响几个，和两次之间至少隔几秒。 */
  limit: z.number().int().positive().default(4),
  gap: z.number().min(0).default(0.03),
  /** 声道不够时先掐小的。3 是一定要听见的：预警、大招、挨打。 */
  priority: z.number().int().min(0).max(3).default(1),
  /** 响的时候把环境声压下去几分贝。 */
  duck: z.number().min(0).default(0),
});
export type Cue = z.output<typeof cueSchema>;

/** 关键帧：[一轮天气的第几秒, 值]，直线插值；分贝低于 SILENT 就停。 */
const track = z.array(z.tuple([z.number(), z.number()])).min(1);
export type Track = z.output<typeof track>;

const roofKind = z.enum(['open', 'tin', 'drum', 'stone']);
export type RoofKind = z.output<typeof roofKind>;

const soundscapeSchema = z.strictObject({
  /** 雨墙沿 Z 从哪扫到哪，和 rain/black_rain 的 wall 一致；从第几秒开始，几秒扫完。 */
  wall: z.strictObject({ from: z.number(), to: z.number(), start: z.number(), seconds: z.number() }),
  /** 头顶是什么：离 at 这么近、又在屋檐下，就用这一种。都不挨着的屋檐当铁皮。 */
  roofs: z.array(
    z.strictObject({ at: z.tuple([z.number(), z.number()]), radius: z.number(), kind: roofKind }),
  ),
  /** 每种头顶下，外面的声音还剩多亮（低通截止，赫兹）、多响（分贝），和混响用哪种空间、多少。 */
  spaces: z.record(
    roofKind,
    z.strictObject({ cutoff: z.number(), gain: z.number(), reverb: z.number(), drum: z.number() }),
  ),
  /** 一直垫着的几层。follows 是跟着雨墙一起到。 */
  layers: z.array(
    z.strictObject({
      sound: z.string(),
      bus: z.enum(BUSES).default('outdoors'),
      under: z.array(roofKind).optional(),
      follows: z.boolean().default(false),
      level: track,
    }),
  ),
  /** 随机冒出来的：rate 每秒几个；在人周围多远，或者就在这几处；都不写是满天都是。 */
  sprinkles: z.array(
    z.strictObject({
      cue: z.string(),
      rate: track,
      around: z.tuple([z.number(), z.number()]).optional(),
      at: z.array(triple).optional(),
    }),
  ),
  /** 到了这一秒响一次。every 是从 time 起每隔几秒再来，到 until 为止。 */
  moments: z.array(
    z.strictObject({
      cue: z.string(),
      time: z.number(),
      every: z.number().positive().optional(),
      until: z.number().optional(),
      /** 早于雨墙到达几秒响；写了就不看 time。 */
      beforeWall: z.number().optional(),
      at: triple.optional(),
    }),
  ),
  /** 待在一处一直响的，离开 far 米就停。 */
  fixtures: z.array(z.strictObject({ cue: z.string(), at: z.array(triple), far: z.number() })),
});
export type Soundscape = z.output<typeof soundscapeSchema>;

/** 一声：只写名字，或者晚几秒、挪几分贝。 */
const cueAt = z.union([
  z.string().transform((cue) => ({ cue, after: 0, gain: 0 })),
  z.strictObject({ cue: z.string(), after: z.number().min(0).default(0), gain: z.number().default(0) }),
]);
const cueList = z.union([cueAt.transform((one) => [one]), z.array(cueAt)]);
export type CueList = z.output<typeof cueList>;

const voiceSchema = z.strictObject({
  /** 声音从脚底往上多高的地方出来，米。 */
  height: z.number().default(1),
  /** 落脚的声音，轻重乘落脚的力度。 */
  footfall: z.string().optional(),
  /** 进入某个状态时响；换了状态，还没响的就不响了。 */
  states: z.record(z.string(), cueList).default({}),
  /** 待在这个状态里一直响。 */
  loops: z.record(z.string(), z.string()).default({}),
  signals: z.record(z.string(), cueList).default({}),
  /** 挨打时跟在材质声后面的一声。 */
  hurt: z.string().optional(),
});
export type CreatureVoice = z.output<typeof voiceSchema>;

const musicSchema = z.strictObject({
  /** 标题和结账。 */
  tavern: z.strictObject({ sound: z.string(), gain: z.number() }).optional(),
  /** 旧王战的几层，一起走；每一段各层多响，分贝。 */
  king: z
    .strictObject({ sounds: z.array(z.string()), levels: z.record(z.string(), z.array(z.number())) })
    .optional(),
});
export type MusicConfig = z.output<typeof musicSchema>;

export interface AudioConfig {
  readonly bank: BankIndex;
  readonly cues: ReadonlyMap<string, Cue>;
  readonly soundscape: Soundscape;
  readonly creatures: Readonly<Record<string, CreatureVoice>>;
  readonly music: MusicConfig;
}

export function loadAudioConfig(content: ContentLibrary): AudioConfig {
  const bank = content.load('audio/bank', bankSchema);
  const cues = new Map(Object.entries(content.load('audio/cues', z.record(z.string(), cueSchema))));
  const config = {
    bank,
    cues,
    soundscape: content.load('audio/soundscape', soundscapeSchema),
    creatures: content.load('audio/creatures', z.record(z.string(), voiceSchema)),
    music: content.load('audio/music', musicSchema),
  };
  checkNames(config);
  return config;
}

/** 名字写错当场报，不等它该响的时候没声。 */
function checkNames({ bank, cues, soundscape, creatures, music }: AudioConfig): void {
  const sounds = (where: string, names: Iterable<string | undefined>): void => {
    for (const name of names)
      if (name !== undefined && !bank.sounds[name])
        throw new Error(`${where} 要的声音 ${name} 不在 content/audio/bank.json 里`);
  };
  const known = (where: string, names: Iterable<string | undefined>): void => {
    for (const name of names)
      if (name !== undefined && !cues.has(name))
        throw new Error(`${where} 要的 ${name} 没写在 content/audio/cues.json 里`);
  };
  for (const [name, cue] of cues) sounds(`cues.json 的 ${name}`, cue.sounds ?? [name]);
  const { layers, sprinkles, moments, fixtures } = soundscape;
  sounds(
    'soundscape.json',
    layers.map(({ sound }) => sound),
  );
  known(
    'soundscape.json',
    [...sprinkles, ...moments, ...fixtures].map(({ cue }) => cue),
  );
  for (const [name, { states, signals, loops, footfall, hurt }] of Object.entries(creatures)) {
    const lists = [...Object.values(states), ...Object.values(signals)].flat();
    known(`creatures.json 的 ${name}`, [
      ...lists.map(({ cue }) => cue),
      ...Object.values(loops),
      footfall,
      hurt,
    ]);
  }
  sounds('music.json', [music.tavern?.sound, ...(music.king?.sounds ?? [])]);
}
