import { z } from 'zod';

const named = z.record(z.string(), z.string());

/** 界面上的全部文案，写在 content/ui/ 里。 */
export const uiText = z.strictObject({
  title: z.strictObject({ name: z.string(), play: z.string(), tour: z.string() }),
  controls: z.array(z.strictObject({ keys: z.array(z.string()), does: z.string() })),
  weather: z.strictObject({
    dry: z.string(),
    raining: z.string(),
    /** 快下雨、正在下，人在露天。 */
    exposed: z.string(),
    sheltered: z.string(),
  }),
  health: z.string(),
  rift: z.string(),
  boss: z.strictObject({ name: z.string(), stages: named }),
  objectives: named,
  verbs: named,
  tips: z.record(z.string(), z.strictObject({ title: z.string(), text: z.string() })),
  speaker: z.string(),
  lines: named,
  meats: named,
  /** 从好到坏，成色不低于 from 的算这一档。 */
  qualities: z.array(z.strictObject({ from: z.number(), name: z.string() })),
  down: z.strictObject({ title: z.string(), cost: z.string(), dropped: z.string() }),
  pause: z.strictObject({
    title: z.string(),
    resume: z.string(),
    restart: z.string(),
    leave: z.string(),
    restartWarning: z.string(),
    regrip: z.string(),
    settings: z.strictObject({
      quality: z.string(),
      tiers: z.strictObject({ low: z.string(), medium: z.string(), high: z.string() }),
      qualityNote: z.string(),
      volume: z.string(),
      music: z.string(),
      effects: z.string(),
      sensitivity: z.string(),
    }),
  }),
  ledger: z.strictObject({
    title: z.string(),
    place: z.string(),
    columns: z.strictObject({ meat: z.string(), quality: z.string(), unit: z.string(), sum: z.string() }),
    nothing: z.string(),
    total: z.string(),
    currency: z.string(),
    falls: z.string(),
    noFalls: z.string(),
    time: z.string(),
    again: z.string(),
    leave: z.string(),
  }),
  verdicts: z.strictObject({
    late: z.string(),
    /** 从好到坏，合计不低于 from、倒下不超过 maxFalls 的取第一条。 */
    tiers: z.array(z.strictObject({ from: z.number(), maxFalls: z.number().optional(), text: z.string() })),
  }),
  loading: z.strictObject({ browser: z.string(), gpu: z.string() }),
});

export type UiText = z.output<typeof uiText>;

/** 按编号取文案；没写的当场报错，免得画面上出现空白。 */
export function lookUp<T>(entries: Readonly<Record<string, T>>, id: string, kind: string): T {
  const found = entries[id];
  if (found === undefined) throw new Error(`content/ui/ 里没有${kind}「${id}」`);
  return found;
}

/** 把 {名字} 换成值。 */
export function fill(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name]));
}

/** 1123 → 1,123。 */
export function money(amount: number): string {
  return String(Math.round(amount)).replace(/\B(?=(\d{3})+$)/g, ',');
}

/** 秒 → 18:42。 */
export function clockTime(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function qualityName(text: UiText, quality: number): string {
  const grade = text.qualities.find(({ from }) => quality >= from);
  if (!grade) throw new Error(`成色 ${quality} 不在 content/ui/ 的 qualities 里`);
  return grade.name;
}
