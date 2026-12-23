import { QUALITY_TIERS, type QualityTier } from '#engine';

/** 从网址参数读出的启动选项。工具脚本靠它控制页面；换画质要重开页面，也靠它回到原处。 */
export interface AppOptions {
  readonly scene: string;
  /** 从哪个场景来的，看完怪回那里。 */
  readonly from: string;
  readonly quality: QualityTier;
  readonly seed: number;
  /** 从哪个机位开始；省略时用场景默认的。 */
  readonly shot: string | undefined;
  /** 从一轮天气的第几秒开始；省略时用机位自己的。 */
  readonly weatherTime: number | undefined;
  /** 用哪一套模型；省略时用 content/model_sets/current.json 写的。 */
  readonly models: string | undefined;
  /** 展台上先看哪只怪；省略时看清单里第一只。 */
  readonly creature: string | undefined;
  /** 只看不玩：带了 view，或者点名要看哪个场景、机位、时刻、哪只怪。 */
  readonly isViewing: boolean;
  /** 自动试玩：人点开始以后由程序按键。 */
  readonly isPiloted: boolean;
  /** 由工具控制：不自动播放、不显示界面，画布用固定尺寸。 */
  readonly isAutomated: boolean;
}

/** startScene、preferred 是网址里没写场景、画质时用的；工具不看人的设置，一律高画质。 */
export function readOptions(search: string, startScene: string, preferred: QualityTier): AppOptions {
  const params = new URLSearchParams(search);
  const quality = params.get('quality') ?? (params.has('automated') ? 'high' : preferred);
  if (!isTier(quality)) throw new Error(`没有画质档位 ${quality}，可用：${QUALITY_TIERS.join('、')}`);
  const weather = params.get('weather');
  return {
    quality,
    scene: params.get('scene') ?? startScene,
    from: params.get('from') ?? startScene,
    seed: Number(params.get('seed') ?? 1),
    shot: params.get('shot') ?? undefined,
    weatherTime: weather === null ? undefined : Number(weather),
    models: params.get('models') ?? undefined,
    creature: params.get('creature') ?? undefined,
    isViewing: ['view', 'scene', 'shot', 'weather', 'creature'].some((name) => params.has(name)),
    isPiloted: params.has('pilot'),
    isAutomated: params.has('automated'),
  };
}

function isTier(value: string): value is QualityTier {
  return (QUALITY_TIERS as readonly string[]).includes(value);
}
