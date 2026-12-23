# 粒子与体积特效

蒸汽、烟、火星、碎屑、墨、灯火、热气、浮尘；体积雾和光柱；糊在镜头上的墨；光怎么灭。雨丝和雨点落地的水花不在这里，归 water-rain；砸进水里、泼出来的水归这里。

| 阶段 | 做什么 | 预算（毫秒） |
| :-- | :-- | --: |
| `volumetrics` | 粒子模拟（计算着色器）、把汽的浓度撒进粗网格 | 0.2 |
| | 体素雾：注入、累加、盖到画面，写 `graph.shared.fogVolume` | 0.9 |
| `transparent` | 粒子受光、排序、绘制，改 `frame.targets.hdr` | 0.5 |

模拟放在 `volumetrics` 而不是 `simulate`：碰撞要读这一帧的 `gDepth` 和 `gNormal`。

## 在场景里用

```json
{ "Transform": { "position": [0, 2, 0], "rotation": [0, 0, -65] }, "Emitter": { "effect": "effects/steam_vent" } }
{ "Transform": { "position": [0, 1, 0] }, "FogBank": { "size": [6, 2, 6], "density": 0.12 } }
```

- `Emitter` 沿实体自己的 **+Y** 喷。`rate` 是数量倍数；`active` 由假变真时从头播，一次性的特效（`ink_burst`、`pressure_burst`、`creature_deflate`、`bubble_pop`）靠它触发。实体删掉后，已经喷出来的会自己散完。
- `FogBank` 是一团固定的雾：管口周围、檐下、锅炉肚子里。没有明确形状的大团汽用它，比粒子便宜；水面上一大片薄汽把 `grain` 调到几米、`wisps` 调到 1，就是撕开的一缕缕。**要看见光柱，光经过的地方得有雾**，密度 0.1 左右起步。
- `Footing { "material": "stone" }` 和 `Walkable` 挂在一起：这块能站的面是木、铁、石、泥还是水（`wood` `metal` `stone` `mud` `water`），决定砸上去飞起来什么。不挂当木板，淹在水面下的当水。
- `Replay { "every": 6 }` 和 `Emitter` 挂在一起：每隔几秒从头再喷一次。
- `LensEffect { "look": "ink" }` 糊在镜头上：`ink` 被墨喷中，`scald` 人被烫。`active` 由假变真时从头播。
- `DyingLight { "active": true, "duration": 1.4 }` 挂在有 `Light` 的实体上：光先缩小，再变红，最后灭。发光的材质由模型那边自己收。
- 灯晕不用单独做，`Light` 会照亮它周围的雾和汽。
- 沸雨檐城的全部摆放在 `content/prefabs/vfx/scald_eaves.json`，场景里引用一次就行。

现有特效（`content/effects/`）：

| 用在哪 | 名字 |
| :-- | :-- |
| 一直在的白汽 | `steam_vent` 阀门 · `steam_seam` 缝里 · `chimney_steam` 烟囱，雨里压短 · `dome_steam` 穹顶汽口，雨越大越多 · `roof_steam` 雨打热铜顶 · `water_steam` 水面 · `ground_steam` 木板地 · `steam_bank` 远处成片的亮汽 |
| 一直在的别的 | `lamp_flame` 灯火 · `scald_heat` 热气 · `dust_motes` 光柱里的浮尘 |
| 触发一次 | `rust_sparks` `rust_sparks_small` 铁锈火花 · `pressure_burst` 泄压爆开 · `steam_attack` 喷汽攻击 · `coal_spit` 喷煤 · `ink_burst` 喷墨 · `severed_limb` 断肢 · `scald_person` 人被烫 · `first_drops` 头几滴雨 · `bubble_pop` 水泡破 · `creature_deflate` 泄气（小怪）· `creature_deflate_large` 泄气（大怪） |
| 怪物，开着就一直喷 | `ink_jet` 旧王喷墨 · `coal_spit` 炉口的火 · `hot_ash` 漏热灰 · `embers` 火炭 · `valve_blast` 六阀齐喷 · `whistle_steam` 汽笛 · `steam_jet` `crab_vent` `steam_leak` 由大到小的漏汽 · `crab_shell_steam` 开壳 · `stoker_steam` `kettle_steam` `creature_scald` `nerve_steam` 身上冒的汽 · `death_gas` `death_gas_small` 死后跑的气 · `stoker_smoke` 黑烟 |
| 怪物，水、血、灰 | `water_jet` `water_leak` `water_dump` `gutter_spill` 喷、漏、泼、淌的水 · `hot_drool` `rust_water` 口水、锈水 · `lamp_pour` `lamp_drip` `lamp_splash` 灯油 · `stump_bleed` 断口的血 · `roof_dust` `ceiling_dust` `rust_dust` `arch_shake` 抖下来的灰 |
| 怪物，砸和裂 | `ground_hit` `ground_hit_large` `body_splash` 砸地、整个摔下来，跟着脚下的材质和干湿变 · `frost_crack` `frost_crack_large` 结霜、冷缩开裂，大的盖得住一整只桶 · `seam_glow` `lamp_glow` `stoker_glow` 缝里透的光 |
| 玩法：打中 | `hit_iron` 火星和漆皮 · `hit_horn` 碎屑 · `hit_flesh` 血沫和水珠，各有大一号的 `_heavy` · `hit_wood` `hit_stone` 打在场景上 · `hammer_slam` 蓄力砸地的一圈 · `hammer_tap` 轻的 · `hammer_vent` 锤头蓄满喷的一口汽，挂 socket_steam |
| 玩法：钩链和肉 | `chain_shake` 链子绷直抖水，沿 +Y 长 1 米，按链长拉长 · `drag_scrape` 拖着走的刮痕和水花 · `flesh_cut` 割一刀往下淌的一小股 · `limb_cut` 割断的断面 · `carried_drip` 扛着走一路滴 |
| 玩法：人 | `soak_steam` 淋雨冒汽 · `step_splash` 湿地上的脚步 · `wade_splash` 蹚水 · `roll_splash` 干地和湿地上翻滚；踩水、水里翻滚、落水的水花在 water-rain |
| 旧王的神经冠 | `crown_soften` 淋软的那一下 · `crown_soft` 软着的时候一直开 · `grip_dust` 支撑腕从拱上打滑漏的灰和石渣，快断时 rate 开到 3 |
| 触发一次，实体放在水面高度 | `ink_slick` 墨在水里化开 · `blood_slick` 血 |

## 玩法里的特效

`gameplay/` 读 `#game` 的状态和事件，自己放特效，玩法不用管。打中的是铁壳、角质还是肉，由 `content/effects/reactions/materials.json` 按怪和部位查。新加一类反应：写一个 `Reaction`，列进 `gameplaySystem.ts`。

## 写新特效

不用写代码。一种特效是 `content/effects/<名字>.json`，由若干层组成，每层三部分：

| 部分 | 管什么 | 共用的放在 |
| :-- | :-- | :-- |
| `emission` | 从什么形状里、多快、多少、多久 | 一般直接写在层里 |
| `motion` | 重力、浮力、阻力、风、翻卷、碰撞 | `content/effects/motions/` |
| `appearance` | 汽、烟和火 `smoke`（写了温度就是火）、火花 `spark`、液体 `liquid`、火苗 `flame`、热气 `haze`、浮尘 `mote`、碎块 `chunk`、水面上化开的 `slick`、贴在面上长出来的 `coating`（灰壳、霜、裂缝） | `content/effects/appearances/` |

每部分可以直接写，也可以写路径引用。字段的含义和单位在 `effects/schema.ts`，写错了启动时报是哪个文件哪个字段。

几样能省事的：

- **大一号小一号的不另写**：`"variantOf": { "effect": "effects/ground_hit", "scale": 2 }`。时间默认跟着尺寸的平方根走，放大了落得也显慢；`amount` 改数量，`tint` 改颜色。自己还可以再加层。
- **跟着脚下变**：层的 `emission.ground` 写上几种材质，只有脚下是它们才喷，而且从脚下那块面上喷。每种材质各写一层，放在同一个特效里。
- **跟着干湿变**：`emission.weather` 用 `wetness`，`influence` 为正越湿越多（水膜），为负越湿越少（灰）。
- **力气跟着 rate 走**：`emission.throttle`，怪物动作里 `strength` 写小了，喷得也近。
- **自己照亮周围**：特效的 `lights`。只有火和炽热的东西要，灯占名额。
- **碰到东西之后**：`motion.collision.mode`，`slide` 汽贴着走、`bounce` 弹、`stick` 挂住往下淌（`flow` 淌多快）、`splash` 碎成小滴。

`content/effects/atmosphere/` 是空气的质感（斑块、贴水面那层汽聚成多大的团、盖住几成水面、光柱往下散得多快、散射、离镜头多远才起雾）。局部灯的 `lampScattering` 雾和粒子共用：灯的影子名额不够时光会穿墙，调高了墙后的汽会莫名发橙。浓度、高度、颜色、风随时刻变，由天气给。

## 汽为什么不像贴片

1. 形状是真的流体模拟：`tools/vfx/bakeFlipbook.ts` 解三维流体，从六个方向各打一次光，存成序列图。帧与帧之间按运动矢量流过去。
2. 每个汽团在计算着色器里收集主光、局部灯和间接光（都带阴影），按六个方向存下来，像素上再和序列图合成，所以受光面、背光面、逆光透亮都对。
3. 所有粒子汽的浓度撒进一张粗网格：汽柱自己会遮自己，雾和光柱也知道那里有汽。
4. 变淡先从薄处碎开；和物体相交时按汽团厚度算露出多少。

汽是最费的：又大又软，一层叠一层。所以它缩到半分辨率画（`quality.ts` 的 `smokeReduction`），再按深度盖回去；火花、墨、碎块之后按全分辨率画，靠汽沿深度的分布（`lib/smoke_layer.wgsl`）知道自己身前有多少汽。加新的大片汽时宁可少而厚，别多而薄：耗时只看盖住多少像素、叠几层。

改序列图：改 `content/effects/flipbooks/<名字>.json`，加 `--draft` 十来秒看个大概，满意了再正式烘（约一分钟）。结果是 BC7 的 KTX2，每套约 11 MB；所有序列图装在同一个贴图数组里，整图尺寸和 mip 级数要一样，三套就会超过单个资源 32 MB 的约定，那时先减小 `cellSize`。

## 看效果

调的时候在处理器上看，不占显卡、不用排队；汽在低档里比真显卡薄，浓度最后以真显卡的图为准：

```
node tools/vfx/strip.ts --scene test_bench --shot hero --seconds 2                          # 九张连续小图
node tools/vfx/strip.ts --creature old_boiler --show drum_vent --skip 2.4 --seconds 2.4     # 装在怪身上看
```

定了再上真显卡：

```
node tools/vfx/record.ts --scene scald_eaves --shot 01_dry --weather 20 --seconds 6   # 录像 + 九宫格拼图
pnpm measure --scene scald_eaves --shot 02_rain --only vfx.                       # 逐 pass 耗时
```

汽要看动态，单帧好看的不一定动得对。

## 目录

| 目录 | 内容 |
| :-- | :-- |
| `effects/` | 配置格式、解析引用、打包成显存布局 |
| `emitters/` | 组件、发射时钟、粒子槽分配、脚下是什么、模拟分几步 |
| `particles/` | 显存缓冲、模拟和绘制的 pass、基数排序、汽浓度网格 |
| `fog/` | 体素雾的 pass、雾团收集、雾跟着风漂 |
| `gameplay/` | 照玩法的状态和事件放特效 |
| `lens/` | 糊在镜头上的效果 |
| `lights/` | 特效自带的灯、光灭掉的过程 |
| `textures/` | 序列图加载、平铺噪声体 |
| `shaders/lib/` | 共用 WGSL；组 1 的 60–69 号绑定归这里 |
| `shaders/smoke/` | 汽缩小了画、再盖回画面 |
| `shaders/looks/` | 每种外观一个文件；新外观加一个文件，在 `particles.wgsl` 加一个分支，在 `effects/appearanceSchema.ts` 加一种 `kind` |

## 约定

- 同一时刻的画面可以重现：哪个槽在哪一步出生由序号算出来，不用原子计数分配；排序是稳定的；汽浓度用定点整数累加。改模拟时别破坏这一点。
- 场景刚出现或天气跳到别的时刻时，会先空跑几秒，汽不是从零开始冒。不想要就写 `"prewarm": false`。
- 数值都在 `content/effects/` 和 `quality.ts`，着色器里只留物理常数和形状函数。
