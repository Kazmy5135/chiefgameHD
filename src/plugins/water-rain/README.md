# 水面与雨

沸腾泥沼的水面、黑雨、檐口滴水、水花，以及雨怎么改变表面。

## 场景里怎么用

```jsonc
{ "name": "marsh", "components": { "WaterBody": { "profile": "water/scald_marsh" } } }
{ "name": "rain", "components": { "Rain": { "profile": "rain/black_rain" } } }
{ "name": "vent", "components": { "Transform": { "position": [-1.5, 0, 5] }, "BoilSpot": { "radius": 1.6 } } }
```

| 组件 | 作用 |
| :-- | :-- |
| `WaterBody` | 有它才画水面，一个场景一个。水面高度是场景的 `levels.water` 加上天气涨的 `waterLevel`。`lee` 是背风的半径，圈里没有风纹，倒影保持完整 |
| `Rain` | 这个世界下什么样的雨，一个场景一个；没有就是 `rain/none`，不下雨、不积水。天气会下雨的场景必须放，单元测试会查 |
| `BoilSpot` | 这一片在翻滚冒泡。`radius` 米，`strength` 0–1。离相机最近的 16 个有效 |
| `WaterDisturber` | 会推开水的东西，挂在贴近水面的骨骼实体上（蟹腿尖、脚、触腕尖）。`radius` 粗细，`reach` 原点高出水面多少米以内算碰到水。最近的 32 个有效。往下快速扎进水面会自己溅一蓬水，大小按 `radius` 乘速度；自己另有特效的写 `"splashes": false` |
| `SunGleam` | 从小孔漏进来的光在水面上的亮斑，把光纹反到周围墙上（锅炉肚子）。最近的 8 个有效 |
| `Seep` | 渗水点：拱顶、触腕这类雨停了还在滴的地方，水珠落到静水上砸出一圈圈小纹。挂在骨骼实体上就跟着动。`flow` 0–1 越大滴得越密，到 1 连成细流；`ground` 是底下实物的高度，水面更高时落在水面。最近的 64 个有效 |

屋檐不用标：挡雨深度图里「这边挡着、旁边空了、屋面往这边倾」的地方自动滴水，会动的蟹壳和假棚子也一样。

## 配置

- `content/water/*.json`：水的长相，格式和每个字段的说明在 `config/waterProfile.ts`。
- `content/rain/*.json`：雨的长相，格式在 `config/rainProfile.ts`。`none` 是不下雨的世界，渗水点仍照它的 `seeps` 画。
- 画质参数在 `quality.ts`。雨什么时候下、多大，只听天气（`content/weather/`）。

## 每个阶段做什么

| 阶段 | pass | 预算（毫秒） |
| :-- | :-- | --: |
| `simulate` | 波纹图案 `water.rings` `swell` `boil`，推水 `water.wake`，光纹 `water.caustics` | 0.2 |
| `shadows` | `rain.shelter` 挡雨深度图，隔几帧重画；`rain.collectDrips` 找滴水点（数、排、写三步，次序固定，截图才能重现） | 0.1 |
| `water` | `water.bounce` 光纹反到檐底和墙上，`water.mirror` 倒影，`water.surface` 水面 | 0.8 |
| `transparent` | `rain.streams` 水帘，`rain.drips` 水珠，`rain.streaks` 雨丝和雨幕，`rain.splashes` 水花 | 0.4 |

`surface` 阶段空着：积水上的涟漪直接在湿润钩子里改法线，省一次复制 GBuffer。

写进 `graph.shared` 的有 `rainShelter`、`rainShelterView`，以及只给本插件用的 `waterSurface`（180）、`waterPatches`（181）、`wakeMap`（182）、`wetDetail`（183）、`waterCaustics`（184）、`wetSurface`（185）、`shelterFrame`（186）、`rainFront`（187），括号里是组 1 的绑定号。

## 几个关键做法

- **波纹**：起伏、雨圈、冒泡各是一张每帧重画的可平铺图案，都是时间的纯函数。图案同时存坡度和坡度平方，远处看不清的波变成粗糙度，所以不闪、远近亮度一致。`lib/water_surface.wgsl` 的 `sampleWater` 是唯一入口，画水面、顶点位移、焦散看到的是同一片水。
- **推水**：跟着相机走的窗口里跑波动方程，格子固定在世界上，相机移动不搬数据。只有它依赖前面的帧，跳时刻后从静水开始。
- **倒影**：高档用镜像相机再画一遍场景，每个像素按自己的水面朝向算反射光线打到多远再去查，不是拿法线偏移贴图；低中档用屏幕空间反射。
- **反光**：照到点 X 的水面反光，等于灯直接照到 X 的倒影 X′ 的光，所以拿 X′ 查灯，再乘光纹、菲涅尔和水面那一点的阴影。
- **倒影里的玻璃**：炉门、灯罩是半透明材质，镜像要在不透明物之后再画一遍半透明的，否则水里没有最亮的那几处。
- **湿润随时间变**：`state/rainResponse.ts` 把一整轮天气积分成表，得到积水、檐口流量、水面骚动、水渍各自的涨落，仍是时间的纯函数。
- **干湿交界**：每一点有个「高低」，湿润程度降到它以下就干。低处先湿后干，交界处留水渍。多孔的变暗，雨停后水渗进去，不留镜面；金属只多一层水膜和水珠。会动的东西（`isMoving`）花纹铺在物体空间，不会在身上游。
- **常年积水**：`wet.standing` 是低洼处一直干不掉的那点水，雨大时才往外漫。

- **停雨后静下来**：短波比长波静得快（`waveSpectrum.ts`），所以倒影先是不碎了，再慢慢不晃，第 16 秒像镜子。
- **雨墙**：暴雨那两三秒不是全场一起变大，是一堵墙从桥扫到闸门（`state/rainFront.ts`）。着色器里要雨强就用 `lib/local_rain.wgsl` 的 `localRain(position)`，别直接用 `frame.rain`。
- **风纹**：阵风吹皱的一条条，远看是深浅相间的带子，参数在 `gusts`。
- **溅水**（`water/splashSystem.ts`）：触腕砸水、怪踩进水里按扎进水面的速度算；人的脚步、翻滚、落水听 `#game` 的事件。样子是 `effects/body_splash` 缩小的三档：`water_step` `water_plunge` `water_slam`。怪溅的水同时最多占 `CREATURE_BUDGET` 那么多粒子，不够时先给力气大的。
- **暴雨里的天光**：雨砸出的小坑朝四面八方，那几成水面（`foam.pits`）映的是四周平均的天光，不是对面的墙。调高了灯影会被盖掉。
- **太阳的闪光**：满云天太阳散成一大片，已经在天空的倒影里了，`sun.beam` 是还成一束的几成，晴天写 1。
- **灯火的倒影**：炉门、灯火在画面上早顶到最白，照真的反射会显得灭了，`lampGain` 把又亮又暖的倒影再提几倍，暴雨里用足、静水上只用一点；`water.wgsl` 的 `LAMP_LIMIT` 封顶，不让火苗抢过炉门。取样竖着抹平（`reflection_planar.wgsl` 的 `smear`），带子才连得上。
- **木板上的积水**：吸水的料雨停后只剩最低洼的几处还积着（`surface_weather.wgsl` 的 `drained`）。
- **湿泥**：贴着水线、朝上的泥沙不积水也不蒙亮水，只湿得发暗（`surface_weather.wgsl` 的 `seepage`）。
- **水下的路**：靠浅处搅起来的淡泥认（`medium.silt`），水底离水面 `depth` 米以内才有。
- **干的一块**：`#game` 的 `boss.dryPatch` 圈出来的地方没有雨丝、水花和雨圈，见 `lib/local_rain.wgsl`。
- **贴水的水雾**：直接算在水面着色里（`foam.spray`），越斜着看越浓；飘起来的白汽归 vfx。
- **水位**：高度只问 `lib/water_level.wgsl`，别拿 y 和 0 比。滴水点很久才重找一次，落到多高由 `landingHeight` 在用的时候和水位比。
- **水色**：水自己发的光主要来自直射光，天光只留 `medium.skyGlow` 那么多，所以影子落得到水面上，檐下和筒里的水近乎黑，倒影才压得住。
- **倒影图外面**：波纹把反射光线带出倒影图时查辐照度体在那个方向的亮度（`unseenReflection`）；一律补天空的话，封闭的筒里水边会发白。
- **檐口**：水不是整圈往下淌，`fallShare` 按世界坐标分格，每格一个落水点，粗细不一，别处偶尔漏一根细的。每股在各自的高度断成水珠；水少了断口往上爬，变珠串，再变单颗。
- **水花**：`lib/splash.wgsl` 按形态画：小坑带一两颗弹起的水珠、碎滴、火星一样的细点、皇冠、贴面的薄沫。`splashForm` 按落在水、木头、金属上各占多少来挑，皇冠在水面上只占一成。大小、寿命、歪斜、软硬都随机；远处看不清单朵，换成大片薄沫。
- **滴水**：屋檐（`dripField.ts`，显卡上从挡雨深度图找点）和渗水点（`seepField.ts`，场景摆的）只管给出点，水珠、落点水花、水圈都由 `dripSprites.ts` 一处画；要加别的滴水来源，实现 `DripSource` 就行。
- **墙上的光纹**：高档隔一个像素算一次，存的是除掉底色的亮度，放大时再乘回去，铜锈不会糊。太阳的反光只照到水面以上 `caustics.sunReach` 米，灯的不限。

## 加新东西

- 新的水：在 `content/water/` 加一份配置，场景里换 `profile`。
- 新的波纹：在 `shaders/simulate/` 写一个输出 `Wavelet` 的图案，`lib/patches.wgsl` 加一层，`sampleWater` 里叠上去。
- 新的水花：`lib/splash.wgsl` 加一种 `FORM_`，写它的 `…Coverage`，在 `splashForm` 里分给哪种表面。

单元测试在 `tests/water-rain/`。
