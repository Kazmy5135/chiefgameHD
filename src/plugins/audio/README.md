# 声音

读 `#game` 的状态和事件、引擎的天气，用 WebAudio 混出来。不碰玩法，不用显卡。素材全是 `tools/audio/` 的脚本合成的，没有外来的。

不在玩（参观、看怪、截图）时不出声，也不载素材。进标题就开始载，人点一下页面才响——浏览器不许没点就出声。素材没载成只在控制台报错，不停下游戏。

## 一声是怎么响的

```
事件、天气 ─→ scene/ 决定放哪个 cue ─→ mix/voices 挑一段、摆位置 ─→ mix/desk 调音台 ─→ 限幅 ─→ 喇叭
```

| 文件 | 管什么 |
| :-- | :-- |
| `audioSystem.ts` | 开 AudioContext、载素材、每帧喂给 `AudioScene`；`late` 阶段，打中当帧就响 |
| `audioScene.ts` | 一整场的声音。给它什么 AudioContext 就响在哪，离线查混音也用它 |
| `scene/weatherSounds.ts` | 一直垫着的几层、零星冒出来的、到点响一次的、待在一处的 |
| `scene/hunterSounds.ts` `creatureSounds.ts` `music.ts` | 人、怪、音乐 |
| `mix/voices.ts` | 一次性的声音：随机变化、距离、同时几个、不够时掐谁 |
| `mix/desk.ts` | 几条总线、屋檐下发闷、两种混响、要紧的一声响时环境声让开、暂停压低 |

耳朵在镜头和人之间，偏向人；朝向是镜头的。

## 配置，在 `content/audio/`

| 文件 | 写什么 |
| :-- | :-- |
| `cues.json` | 每个声音多响、音高差多少、几米内是原音量、同时最多几个、多要紧、让环境声让开几分贝。字段含义在 `config.ts` |
| `soundscape.json` | 天气每一秒各层多响（分贝，-50 以下是没有），头顶是铁皮、铁桶还是石拱 |
| `creatures.json` | 每只怪换到哪个状态、发哪个信号时响什么 |
| `music.json` | 标题和结账放哪段，旧王每一段各层多响 |
| `bank.json` | 脚本写的，别手改 |

素材都调到同样响（-20 LUFS），所以轻重只看 `cues.json` 的 `gain`。名字写错，一进标题就报。

`soundscape.json` 按一轮天气的第几秒写；`tests/audio/config.test.ts` 拿它和 `weather/scald_cycle` 对，天气改了时刻它会报。带 `follows` 的几层跟着雨墙走，桥那边先响，闸门最后响。

## 给界面

```ts
import { setVolume, volumes } from '../plugins/audio/index.ts'; // 只有 src/app/ 能引
setVolume('music', 0.5); // master 总音量，music 音乐，effects 其余，0–1，马上生效
```

## 做声音、查声音

要 Python 3、numpy、scipy、Pillow 和 ffmpeg。

```bash
python tools/audio/build.py                      # 合成全部，压成 public/assets/audio/*.ogg；没改过的用缓存
python tools/audio/inspect_bank.py               # 逐段量响度、峰值、直流、接缝、几个变化像不像
python tools/audio/inspect_bank.py --draw hit_   # 频谱图，output/audio/sheets/hit_.png
node tools/audio/mixdown.ts weather              # 用游戏里的混音代码离线混一段，顺便量主线程耗时；不占显卡
python tools/audio/inspect_mix.py weather        # 每秒多响多亮，和一张长频谱图
```

加一个声音：在 `tools/audio/synth/` 里写一个带 `@shot` 或 `@looped` 的函数，`build.py`，再到 `cues.json` 写一条。想直接听，打开 `output/audio/mix/*.wav`。
