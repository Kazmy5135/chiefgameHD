# 水面与雨

沸腾泥沼的水面、黑雨、檐口滴水、水花，以及雨怎么改变表面。

## 场景里怎么用

```jsonc
{ "name": "marsh", "components": { "WaterBody": { "profile": "water/scald_marsh" } } }
{ "name": "vent", "components": { "Transform": { "position": [-1.5, 0, 5] }, "BoilSpot": { "radius": 1.6 } } }
```

| 组件 | 作用 |
| :-- | :-- |
| `WaterBody` | 有它才画水面，一个场景一个。水面永远是 y = 0 |
| `BoilSpot` | 这一片在翻滚冒泡。`radius` 米，`strength` 0–1。离相机最近的 16 个有效 |
| `WaterDisturber` | 会推开水的东西，挂在贴近水面的骨骼实体上（蟹腿尖、脚、触腕尖）。`radius` 粗细，`reach` 原点高出水面多少米以内算碰到水。最近的 32 个有效 |

屋檐不用标：挡雨深度图里「这边挡着、旁边空了、屋面往这边倾」的地方自动滴水，会动的蟹壳和假棚子也一样。

## 配置

- `content/water/*.json`：水的长相，格式和每个字段的说明在 `config/waterProfile.ts`。
- `content/rain/black_rain.json`：雨的长相，格式在 `config/rainProfile.ts`。
- 画质参数在 `quality.ts`。雨什么时候下、多大，只听天气（`content/weather/`）。

## 每个阶段做什么

| 阶段 | pass | 预算（毫秒） |
| :-- | :-- | --: |
| `simulate` | 波纹图案 `water.rings` `swell` `boil`，推水 `water.wake`，光纹 `water.caustics` | 0.2 |
| `shadows` | `rain.shelter` 挡雨深度图，隔几帧重画；`rain.collectDrips` 找滴水点 | 0.1 |
| `water` | `water.bounce` 光纹反到檐底和墙上，`water.mirror` 倒影，`water.surface` 水面 | 0.8 |
| `transparent` | `rain.drips` `rain.streaks` `rain.splashes` | 0.4 |

`surface` 阶段空着：积水上的涟漪直接在湿润钩子里改法线，省一次复制 GBuffer。

写进 `graph.shared` 的有 `rainShelter`、`rainShelterView`，以及只给本插件用的 `waterSurface`（180）、`waterPatches`（181）、`wakeMap`（182）、`wetDetail`（183）、`waterCaustics`（184）、`wetSurface`（185）、`shelterFrame`（186），括号里是组 1 的绑定号。

## 几个关键做法

- **波纹**：起伏、雨圈、冒泡各是一张每帧重画的可平铺图案，都是时间的纯函数。图案同时存坡度和坡度平方，远处看不清的波变成粗糙度，所以不闪、远近亮度一致。`lib/water_surface.wgsl` 的 `sampleWater` 是唯一入口，画水面、顶点位移、焦散看到的是同一片水。
- **推水**：跟着相机走的窗口里跑波动方程，格子固定在世界上，相机移动不搬数据。只有它依赖前面的帧，跳时刻后从静水开始。
- **倒影**：高档用镜像相机再画一遍场景，每个像素按自己的水面朝向算反射光线打到多远再去查，不是拿法线偏移贴图；低中档用屏幕空间反射。
- **反光**：照到点 X 的水面反光，等于灯直接照到 X 的倒影 X′ 的光，所以拿 X′ 查灯，再乘光纹、菲涅尔和水面那一点的阴影。
- **湿润随时间变**：`state/rainResponse.ts` 把一整轮天气积分成表，得到积水、檐口流量、水面骚动、水渍各自的涨落，仍是时间的纯函数。
- **干湿交界**：每一点有个「高低」，湿润程度降到它以下就干。低处先湿后干，交界处留水渍。多孔的变暗，金属只多一层水膜和水珠。

## 加新东西

- 新的水：在 `content/water/` 加一份配置，场景里换 `profile`。
- 新的波纹：在 `shaders/simulate/` 写一个输出 `Wavelet` 的图案，`lib/patches.wgsl` 加一层，`sampleWater` 里叠上去。
- 新的水花：`lib/splash.wgsl` 的 `splashStyle` 加一行。

单元测试在 `tests/water-rain/`。
