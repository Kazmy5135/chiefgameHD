# 怪物的动作与行为

**加一种怪只加配置和模型，不改代码。** 现在有伞背沸蟹（`kettle_crab`）、假铆钉（`false_rivet`）、借檐的（`false_eaves`）、接雨的（`rain_catcher`）、添煤的（`stoker`）、挂檐灯（`roof_lamp`）、过路管（`pipe_worm`）和两个 Boss：湿檐旧王（`eaves_sovereign`）、老汽包（`old_boiler`），用方块骨架顶替正式模型。

模拟本身不碰引擎：`CreatureSimulation` 只要一份 `Surroundings`（雨、地面、屋檐、猎手），每个固定步走一次，吐出事件。测试、离线出图和引擎用的是同一份代码。

## 一步里发生什么

```
行为（状态机 / 演示模式）→ 动作（站姿 + 单次动作，惯性化混合）→ 整体移动
  → 叠加：呼吸和小抽动、受击、拖尾、看人、身体随步子起伏
  → 每个通道过一遍弹簧，限制在关节范围内 → 摆骨骼
  → 吊着的荡起来，管身沿着头走过的路摆好 → 腿：落脚点 + IK，踩住的脚拽着身体
  → 尾、触腕、颈链：带惯性的节点链
  → 命中、预警、特效开关
```

中间全靠**通道**串起来：每个能动的量是一个带名字的数，如 `shell.open`、`claw_l.lift`、`leg_r2.grip`。各模块都只往通道上加数，互不认识，所以可以随意增减。

| 目录 | 管什么 |
| :-- | :-- |
| `rig/` | 骨架、通道、姿态 |
| `ik/` `modules/` `dynamics/` | 多节腿 IK；步态、呼吸、受击、注视、拖尾、弹簧链、会涨会落的量；弹簧和惯性化 |
| `motion/` | 关键姿态 → 曲线 → 播放 |
| `behavior/` | 状态机、条件、活动、演示模式 |
| `combat/` | 血、韧性、部位和弱点；攻击判定 |
| `creature/` | 一只怪、整场模拟、移动、怪与怪共用的位置 |
| `target/` `blockout/` | 占位猎手；方块骨架生成器 |

## 骨骼约定

- 米，+Y 朝上，+Z 朝前，左边是 +X；左右用 `_l`、`_r`，编号接在后面：`leg_l1_femur`。
- 配置只写左侧，右侧自动镜像。`claw_l.swing` 和 `claw_r.swing` 的正值含义相同，都往外。只写了 `_r` 的就是只有右边有。
- 所有转轴都按**静止姿态下的模型轴**写，建模软件里骨头自己朝哪无所谓。静止姿态要站直、左右对称。
- 骨架第一个节点是根，在脚底中心。每条腿末端要有 `*_foot` 空节点，标出落地点；链条末端同理。

## 配置

`content/creatures/<名字>.json` 是总表：体型、移动的分量、步态、呼吸、受击、血量和部位、特效挂点、给别的怪待的位置。它引用同名目录里的三个文件。字段的含义写在各 schema 的注释里。

**`rig.json`**（`rig/rigSchema.ts`）：骨头怎么动。

```json
"shell.open": { "bone": "shell", "rotate": [-1, 0, 0], "range": [0, 35], "spring": "shell" }
```

**`motions.json`**（`motion/motionSchema.ts`）：关键姿态，加上命中球、预警、特效和信号的时间窗口。没写到的通道保持站姿；`*` 一次写多个通道；`mirrorOf` 得到左右反过来的动作。

```json
"crab_vent": {
  "duration": 3,
  "keys": [
    { "at": 0.15, "pose": { "shell.open": 0, "body.y": -0.12 } },
    { "at": 1.5, "pose": { "shell.open": 35, "body.y": 0.1, "mouth_*.open": 24 } },
    { "at": 2.72, "ease": "in", "pose": { "shell.open": 0, "body.y": -0.12 } }
  ],
  "emit": [{ "from": 0.35, "to": 2.5, "emitter": "shell_steam" }]
}
```

命中、预警、特效的窗口都能写 `gate`，通道的值在范围里才算数。老汽包关掉的侧阀不喷，就是一个动作六个窗口，各看各的阀：`"gate": { "channel": "valve_l1.turn", "max": 360 }`。

写动作时：先反向蓄力，打出用 `in` 或 `snap`，收招留长，手脚的关键时间错开一点。过冲不用写，弹簧会给。某个通道在动作中途才第一次出现：写了 `ease` 的，从上一个关键帧才开始动；没写的，从头慢慢过去。

除了 `rig.json` 里的，每只怪还有这些通道：

| 通道 | 作用 |
| :-- | :-- |
| `root.forward` `root.side` | 动作自带的移动，米/秒 |
| `root.steer` `root.track` | 行为能不能让它走、让它转，0–1 |
| `life` | 呼吸和小动作的强度，死了写 0 |
| `tempo` | 动作播放和动作自带位移的快慢，1 是原速 |
| `stance.lock` | 写 1，踩着的脚一步不挪，够不着就拽身体。老汽包下雨时靠它 |
| `leg_*.grip` | 1 踩地，0 悬空；悬空时用 `out` `up` `along` 摆脚的位置，`curl` 让末节往里扣 |

**`behavior.json`**（`behavior/behaviorSchema.ts`）：状态机。每个状态有站姿、进来时播的动作、持续做的一件事、去往别处的条件；`interrupts` 在任何状态都先看。能用的条件和活动登记在 `behavior/conditions.ts`、`behavior/activities.ts`，加新的只在那里加一项。

- **天气**：条件 `rain` 分 `dry`、`incoming`、`falling`，也可以写提前多少秒。
- **配合**：`tags` 是给同伴看的标记，条件 `peers` 数附近带某个标记的有几只。同时出手的上限、睁眼一颗传一颗，都靠它。活动 `surround` 让带同一标记的围成一圈，间隔自己拉匀；三颗一起钉鞋是一颗先围，附近的来凑满三颗，再等人站住（`targetSpeed`）。
- **位置**：蟹在总表的 `slots` 里提供壳底的位置，铆钉用 `seekSlot`、`leapToSlot` 去占。墙上的钉眼、横梁、管口、棚顶由场景用 `simulation.slots.add` 提供；带 `rail` 的位置能沿着挪（`followRail`）。
- **盘在别的怪身上**：位置带 `loop` 就是一圈，给长条的怪用。蟹的 `between_legs` 站着时在肚子底下，缩壳时摊到外面从腿上搭过去。头用 `root.forward` 往里绕，活动 `windToTarget` 绕到人那一侧；总是往宿主左边绕，所以动作里 `side_*` 写负数就是往外拐。
- **几个人里盯谁**：文件开头的 `prey`，不写是最近的。`farthest` 只在 `within` 米内挑最远的；带 `attack` 标记的状态里不换人。
- **弱点和破防**：部位的 `exposed` 写哪个通道张开到多少算露出来；`vital: false` 的部位伤害照算、能逼它松手，但不扣总血；韧性打光发 `broken` 信号。部位的 `plated` 写哪一面披甲、哪几节披甲，从那一面打用另一个倍率，结果里 `plated` 为真。
- **Boss 分阶段**：条件 `health` 加 `once`，或者数破防次数的 `meter`。
- **挨打**：除了 `hit`、`broken`，还有带种类和部位的 `hit:hook:shell`、`broken:leg_l1`。

### 分量

步态写在总表的 `gait`，身体怎么跟着晃写在 `sway`。大家伙靠这几个可选项显重：

- `gait.anticipate`：抬脚前多少秒开始挪重心。`sway.brace`：同时身体往对面歪几度。
- `gait.stride`：一个周期最多跨多远。腿够不着时脚踝会去凑长度，靴子就歪了；写上它，再快只加快步子。
- 大平脚的腿，膝盖的最小弯度别写 0，留 15 到 20 度；从伸直的地方起步，IK 可能改让脚踝去折。

### 触腕、链子、尾巴

都写在 `rig.json` 的 `tentacles` 里：一串同名编号的骨头，加上硬度、粗细、每节最多弯多少。左右成对的只写左边。每条有这些通道，前面加上触腕的名字：

| 通道 | 作用 |
| :-- | :-- |
| `yaw` `pitch` | 根部朝哪，度 |
| `bend_a` `bend_b` `bend_c` | 根段、中段、梢段一共弯多少度；`side_*` 是往侧面 |
| `wave` `lag` | 自己起伏多大；力从根传到梢晚几倍 |
| `tense` `limp` `stretch` | 硬几倍；瘫软几成；伸长几倍 |
| `reach` `turn` `dist` `height` `tip` | 去够目标几成，够目标的哪一侧、多远、多高，用梢还是用卷人的那一段够 |
| `lock` | 1 时落点不再跟人，给人躲的机会 |
| `wrap` `grip` | 缠住目标几成；去抓场景里的抓点 |

- **摆姿势不用猜角度**：`tools/creatures/fitTentacle.ts` 把空间里的一条曲线换成通道值。
- **抓点**由场景放进 `Surroundings.holds`，触腕自己挑近的、不够长了自己换：先松开、垂下，再荡过去搭住。总表的 `support` 写少一条支撑，身体往哪边坠多少。
- **能砍断**：总表 `vitals.limbs` 写每条多少血、砍多少会先松手、从第几节断。动作里的信号 `sever:<名字>` 也能断。断下的一截会撞上 `Surroundings.solids` 里的盒子，弹开、滑落。

### 吊着的和长条的

- 总表的 `suspension`：吊在位置上的怪，链子一头钉在吊点，身体当摆锤。通道控制链子放多长、往哪边使劲，挨打会荡出去。
- 总表的 `spine`：中间一节，两头各一条触腕。头走过哪，后面每一节都从哪走过。动作信号 `reverse` 让两头互换，之后动作里写的「前」就是另一头，左右和特效跟着换。
- 腿可以长在任何一节上，跟着那一节走。

### 动作信号

大多数信号只是告诉行为和外面「发生了」，这几个有动作：`release` 放开抓着的人，`reverse` 两头互换，`sever:<名字>` 断一条。外面的事用 `creature.notify('…')` 送进来，如旧王被铁链拽住是 `dragged`。

### 会涨会落的量

水位、炉温、压力、阀门写在总表的 `meters` 里，不用写代码。按条件涨落，遇到信号加减，再驱动通道和特效；行为用条件 `meter` 读。

```json
"pressure": {
  "range": [0, 100],
  "flow": [{ "rate": 5, "when": { "rain": "falling" } }, { "rate": -0.6 }],
  "on": [{ "signal": "burst", "to": 30 }],
  "drive": [{ "channel": "strain", "curve": [[60, 0], [100, 1]] }]
}
```

呼吸（`life`）和拖尾（`drag`）的每一项都能写 `by`，强度再乘一个通道的值：压力越高抖得越急，水越满晃得越厉害。

配置写错会在载入时报出是哪个文件、哪个动作、哪个通道。

## 加一种怪

1. 写 `<名字>/blockout.json`，用几个方块搭出骨架；有正式模型就跳过。
2. 写 `rig.json`，把每个自由度的范围照设计稿填上。
3. 写站姿和走路，用下面的工具看；再写攻击、受击、死亡。
4. 写 `behavior.json`，用 `--hunter` 看它自己打。
5. 把名字加进 `tests/creatures/motionQuality.test.ts` 开头的列表：它会把每个动作播一遍，查脚打滑、骨头跳变和关节越界。

## 看和测

```bash
node tools/creatures/preview.ts --creature kettle_crab --show crab_slam      # 演示一个动作或状态
node tools/creatures/preview.ts --creature kettle_crab --hunter 0,0,5 --seconds 20 --weather 50
npx vitest run tests/creatures
```

`--meter pressure=90` 把某个量定住再看；`--notify dragged@12` 在第 12 秒送一件外面的事进去；`--distance 1.6` 拉近看小怪；`--walk 0.8` 让它一边往前走一边演，看步态用。不需要显卡，连环图和动图在 `output/creatures/`。吊梁、桥拱、管口这些布景在 `tools/creatures/scenes.ts`，`HOME` 写哪只怪默认在哪个布景里演。`tools/creatures/stage.ts` 是不带引擎的小舞台，写测试直接用。

## 接引擎

现在插件只登记了模型生成器 `creature_blockout`。等引擎导出 `Transform`、`Model`、`Animator`、`Shelter`、`Emitter` 和天气实例后，再接这两个系统：

| 阶段 | 做什么 |
| :-- | :-- |
| `fixed` | 组件凑成 `Surroundings`，调 `simulation.step`，把 `strike` 交给猎手，把 `footfall` 交给水花和震动 |
| `procedural` | `Pose.interpolate(previousPose, pose, alpha)`，再用 `nodeTransform` 写进 `Animator.pose`；特效强度写进 `Emitter` |

随机一律来自 `context.random.fork()`；同一个种子，结果逐位相同。
