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
| `bridge/` | 和引擎打交道的都在这：组件、系统、展台、给玩法用的函数 |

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

几根骨头总是一起到位的，像收嘴，写进 `shapes`：一个通道从 0 到 1，每根骨头写到 1 时转多少、挪多少，中间按比例。`rest` 是平时停在哪儿；动作里只写这一个通道。轴按静止姿态的模型轴写，左右两侧都要写全。

```json
"mouth.shut": { "rest": 1, "bones": { "jaw_1": { "axis": [-1, 0, 0], "degrees": -50, "move": [0, -0.2, -0.13] } } }
```

同一根骨头有好几个自由度时，各自的范围叠起来可能歪过头。`cones` 给总歪斜设个上限，还能随一个通道变：挂檐灯的囊水越满越歪不动。

```json
"cones": { "sac": { "by": "sac.swell", "limits": [[0, 25], [0.1, 20], [0.2, 15]] } }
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

写动作时：先反向蓄力，打出用 `in` 或 `snap`，收招留长，手脚的关键时间错开一点。过冲不用写，弹簧会给。开头不用写起始姿势，动作从身体此刻真正在的地方出发。某个通道在动作中途才第一次出现：写了 `ease` 的，从上一个关键帧才开始动；没写的，从头慢慢过去。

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
- **从高处摔下来**：状态里的 `dropDown` 写几秒落到地上，`face` 让它落地时脸朝着人。
- **弱点和破防**：部位的 `exposed` 写哪个通道张开到多少算露出来；`vital: false` 的部位伤害照算、能逼它松手，但不扣总血；韧性打光发 `broken` 信号。部位的 `plated` 写哪一面披甲、哪几节披甲，从那一面打用另一个倍率，结果里 `plated` 为真；整个都是硬壳的写 `armored`。打在露出来的弱点上，结果里 `weak` 为真。
- **排队出手**：小怪的行为写 `polite: true`，一局里同时最多几只对一个人出手、残血时让不让，由「一局的怪」里的 `pacing` 定。大怪不写，但它出手也占一个名额。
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
- **抓点**由场景放进 `Surroundings.holds`，触腕自己挑近的、不够长了自己换：先松开、垂下，再荡过去搭住；`Surroundings.walls` 是它插不进去的面。总表的 `support` 写少一条支撑，身体往哪边坠多少。
- **能砍断**：总表 `vitals.limbs` 写每条多少血、砍多少会先松手、从第几节断。动作里的信号 `sever:<名字>` 也能断。断下的一截会撞上 `Surroundings.solids` 里的盒子，弹开、滑落。
  - `tear` 是断之前先绷多少秒。松手、绷紧、断开各发一个信号 `loose`、`tearing`、`severed`，再跟一个带名字的（`tearing:arm_l3`），行为、特效、声音和玩法都收得到。
  - 部位写 `strains`，打它就算在列出来的那几条上，挑头一条还没断的。旧王的攻击腕这样写：人抡卡在地里的腕，断的是同侧撑着拱的那条。只写左边，右边自动镜像。

### 吊着的和长条的

- 总表的 `suspension`：吊在位置上的怪，链子一头钉在吊点，身体当摆锤。通道控制链子放多长、往哪边使劲，挨打会荡出去。
- 总表的 `spine`：中间一节，两头各一条触腕。头走过哪，后面每一节都从哪走过。动作信号 `reverse` 让两头互换，之后动作里写的「前」就是另一头，左右和特效跟着换。
- `spine.maxBend` 是相邻两节最多拐多少度：头急转弯时后面切着角过，缠人腿也不会折出死角。
- 腿可以长在任何一节上，跟着那一节走。
- 管身上的肉圈各是一个通道（`back_gum_5.swell` 到 `front_gum_5.swell`），换头时自动对调。平时靠 `life` 里逐圈错开的呼吸起伏，`outward` 是只往外鼓、不往里缩；喷汽前由动作的关键帧从尾到头推过去。

### 不插进地里

- 总表的 `bumpers`：身上容易蹭到地的几处，球或者一圈边。先压扁自己、往上缩，还不够才把身体托起来；待在梁上、管子里时不管。
- 总表的 `layDown`：会搭到地上的手臂、钳子、脖子，从身子到梢写关节，再写梢头最先碰地的几处。动作把它们摆到地面以下时，一节节抬到刚好贴地，瘫下来就自然摊着；悬空的腿自动这样，不用写。
- 悬空的脚碰到地会摊开贴着地面，不用在动作里躲。

### 动作信号

大多数信号只是告诉行为和外面「发生了」，这几个有动作：`release` 放开抓着的人，`reverse` 两头互换，`sever:<名字>` 断一条。外面的事用 `creature.notify('…')` 送进来，如旧王被铁链拽住是 `dragged`。旧王还听两个：`recover` 是露够了冠、该爬回去了，多久由关卡定（没人叫它，40 秒后自己走）；`mercy` 是人快不行了，每步都送，它就放慢出手，不喷墨、不震地，躲雨时不伸手抓人。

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

## 放进场景

每种怪有一份预制体 `content/prefabs/creatures/<名字>.json`，放在场景**最外层**，写上位置和朝向，之后它自己走：

```json
{ "prefab": "prefabs/creatures/old_boiler", "components": { "Transform": { "position": [30, 0.5, 16] } } }
```

| 组件 | 写什么 |
| :-- | :-- |
| `Creature` | `definition` 总表；`slot` 出场就占着的位置，如 `throne`，不写或 `null` 是站在地上；`meters` 出场时各个量；`ambush` 见「埋伏」；`posture` 没被惊动时摆的站姿，要和效果图一样时用；`isDormant` 一直睡着，谁来都不醒；`scaldFactor` 沸雨烫它的伤害乘几；`showcase` 见「展台」 |
| `Hunter` | 怪物眼里的人，脚底在实体原点。`control`：`player` 位置由别处写，`still` 站着当靶子，`roam` 自己绕圈躲雨。玩家每步写 `health`（0–1，0 是倒下了，怪当他不在）和 `isEvading`（滚着，打不着也抓不住） |
| `SlotRail` | 和 `Slot` 放在一起：挂灯的梁往一边能挪几米，管口往里有多深。梁不写就挪不了，管口不写按 3.4 |
| `Vault` | 旧王吊着的桥拱，见下 |
| `CreatureExhibit` | 展台，见下 |

怪物从引擎读这些，不用另外登记：`Walkable` 是地面，`Shelter` 是屋檐，`Slot` 是能待的位置，天气的 `rain` 决定躲不躲、喝不喝。

要知道的几条：

- `Shelter`、`Solid`、`Slot` 和 `Vault` 只在载入时读一次；`Walkable` 每次现查。
- 走路认 `Solid`：身子和脚都不进去，写了 `detour` 的会绕过去。
- `lamp_hook` 标在梁底、`facing` 朝下，灯沿实体的 X 挪；`pipe_mouth` 的朝向是管口外面，墙里头等着的那一处（`pipe_exit`）自动配好。
- 踩出栈道就落到水底。
- 模型载完它才进场，因为身子长短要照模型来。

### 埋伏

`ambush` 让它先在起点等着，被惊动了再走到该去的地方，之后照平常那样过：

```json
"Creature": { "ambush": { "path": [[16, 0, -1], [8, 0, 0]], "rouse": 12 } }
```

- 等着的时候一步不挪，也看不见人；下雨照样在原地缩壳、喝水。
- 猎手离它或离 `path` 上任何一处不到 `rouse` 米、它挨了打、别处发 `signalCreature(world, entity, 'rouse')`，都会惊动。缩着壳的等雨停了再动身。
- `path` 依次走过去，中间几处当拐弯用。它撞上柱子、墙板会贴着滑过去，但不会自己绕路，直线过不去就多写一处；离比它高的台面边留出身子加钳子那么宽，沸蟹是 4 米。路上猎手贴到 3 米内或它再挨打，就地动手。
- 高低差 1.2 米以内的台面能自己上下：脚先提过台沿再放，身体跟着撑起来、蹲下去；不要让它停在台沿边上打，那儿一脚高一脚低，腿容易蹭到台板。总表里写了 `ledge` 的小怪不爬：高低差过了它，人在同一层就贴着边走，在另一层就跳过去。
- 排好路线跑一遍 `node tools/creatures/entrance.ts <实体名>`：在正式场景里从惊动走到动手，报出陷进台面、穿柱子墙板、脚打滑各在第几秒、哪根骨头；`--path "[[x,y,z],…]"` 不改场景先试一条。不用显卡，一只二三十秒。
- 过路管出场就占着 `pipe_exit`、挂檐灯占着 `lamp_hook` 的，不用写 `ambush`：人走近了自己出来。没有 `SlotRail` 的钩子也能挂，够不着人就跳下来。
- 走路绕开 `Solid`，跳下来不会落到墙那边。身子中心离墙多远，不写按 `radius` 的七成，腿跨不过去的小怪在总表里写 `girth`。挂灯的钩子离墙要有 0.5 米，不然腿碰墙。喇叭、檐板、手臂这类伸到身子外面的部位列在总表的 `feelers` 里，它们碰上柱子和墙板，身子会往旁边让。找地方淋雨会留出转身的空。
- 有墙有柱子的地方，行为里这样写：移动活动（`approach`、`strafe`、`seekSlot`）加 `"detour": true` 就会绕过去，绕不过去就停下看着人；条件 `"route": {}` 是「走得到人跟前」，躲着的怪出来之前先问它，`detour` 限制最多肯绕几米；出来以后又走不通的，用 `lasting` 加 `not` 回去躲。一次几毫秒，写在别的条件后面，前面的不成立就不查。
- 管口背后没地方藏的，`SlotRail` 写 `"travel": 0`，过路管就不钻也不从那里出来。
- 哪种怪能埋伏，看行为里有没有写 `entrance`：借哪个状态的步态、多快、哪边朝前；`rouse` 是惊动后先进的状态（睡着的先醒、趴着的先站起来），`arrive` 是走到以后接着进的状态，不写就从头来过。

### 一局的怪

场景里摆的怪是给参观和对图用的。真玩的时候另有一份 `content/encounters/*.json`，开局、重来各调一次：

```ts
startEncounter(world, 'encounters/scald_eaves'); // 场上的怪全拿走，照这份从头放；下一个固定步就位
```

- `creatures`：每只的 `name`、`creature`（预制体名）、`position`、`yaw`，其余字段同 `Creature` 组件。
- `pacing`（`behavior/pacing.ts`）：`strikers` 同时最多几只对一个人出手，`rest` 两招之间至少歇几秒；`weak` 是残血时换用的一套，`scalded` 是他淋着雨时的；`reserved` 这几块地方小怪不动手，留给 Boss。
- `scaldFactor`：沸雨烫怪的伤害乘几，和玩法给人的伤害倍率写成一样。
- `attention`：离人这么远以外的怪动得慢几拍，省主线程，米。
- 一局里的怪平常每两个固定步走一次（每秒三十次），一次顶两步的时间，画面在两次之间插值；没事干又离人远的更稀，见 `simulation.ts` 的 `CALM_PACES`。没有 `Encounter` 的场合（展台、截图、测试）每步都走。总表写 `everyStep` 的（旧王）打斗时也每步都走：触手靠惯性甩，步长一大尖子就晚到，判定会落空。

### 桥拱

旧王要有地方抓。把 `Vault` 挂在拱正中的水面上，+Z 朝拱口，尺寸照石桥写，一次给出拱面上的抓点、正中能左右挪的位置，和触腕插不进去的石头。现成的例子是 `scenes/creature_arch`：

```json
"Vault": { "half": 8, "spring": 5, "rise": 7, "depth": [-4.1, 2.1], "rows": [-3.6, -2.3, -1, 0.4, 1.8],
           "seat": { "kind": "throne", "height": 3, "slide": 1.5 } }
```

抓点有两种，触腕的 `grip.kind` 选一种：`arch` 在拱肚上，`rim` 在拱口正面的拱圈上，腕从拱里绕出来搭过去。`lip` 是拱圈比墙面凸出多少，默认 0.55。抓点到腕根的距离要比腕长短一成左右，不然腕绷成一根直棍。

拱下另要 `Shelter`（它下雨时往里缩）和水下的 `Walkable`（被拽下来时落在上面）。

### 玩法怎么碰它

从 `src/plugins/creatures/index.ts` 引入，只有 `src/app/` 和 `src/play/` 能用：

```ts
hitCreature(world, entity, { position, direction, damage: 20, impact: 8, kind: 'bullet' });
signalCreature(world, entity, 'dragged');
for (const { entity, event } of creatureReports(world, lastTime)) … // strike、footfall、signal、state
```

打一下，行为会收到 `hit`、`hit:<种类>`、`hit:<种类>:<部位>`，部位由 `position` 离哪块近决定。场景里的东西碰到它也走这里：

| 种类 | 什么时候发 | 它怎么反应 |
| :-- | :-- | :-- |
| `crash` | 添煤的冲撞时撞上柱子、墙 | 撞晕，露出背板 |
| `drain` | 打开接雨的后腰的排水轮，`position` 给在轮子上 | 水漏掉，弯腰 |
| `valve` | 拧上老汽包的侧阀，`position` 给在阀上 | 那只阀不再喷，它会伸手去掰回来 |
| `hook` | 巴尔托的钩子 | 沸蟹掀翻；梁上的灯飞到人跟前摔晕；管子被扯出管口、绷成直棍。站在地上的，玩法可以直接挪 `mover.position` 往回拽，柱子和墙照样挡得住 |
| `cryo` `nail` `bullet` | 对应的武器 | 冻住、钉住、打碎水表 |

### 展台

`CreatureExhibit` 让一只怪不想事情，反复演一个动作，给「挑一只怪看动作」用。清单在 `content/creatures/<名字>/showcase.json`，写了这份的怪才列出来。

```ts
const creatures = listExhibits(content);              // 每只：id、中文名、机位、动作清单
showExhibit(world, creatures[0].items[2].exhibit);    // 换怪、换动作都是这一句，重复点会从头演
engine.camera = { ...engine.camera, ...viewExhibit(world, creatures[0], { yaw: 35, pitch: 10 }) };
```

场景里要先有一个带 `CreatureExhibit` 的实体，用哪个场景清单里写着：`scene`，不写是 `scenes/creature_stage`，旧王是 `scenes/creature_arch`，挂檐灯、过路管、假铆钉是 `scenes/creature_haunts`（一根横梁、一面带管口和铆钉眼的墙）。每条都一样的写在 `shared` 里。条目里还能写：

- `slot`：占哪类位置演，`null` 是站在地上；`from`：歇的时候是哪个状态。
- `walk`：边演边走。走出 `leash` 米（不写是 10）就回到展台重来；钻进管子出不来的写小一点。
- `then`：演完紧接着演哪几个，整串算一遍。过路管冒头、喷汽、缩回去就是一条。
- `view`：和这只怪平常的机位不一样的地方：高低、远近、绕过去多少度。`at` 是一直盯着展台坐标里的一点，不跟着它走。

换怪要等新模型载完，中间台上是空的。

## 换正式模型

动作和配置一个字不改。模型的骨头同名、静止姿势也一样，就什么都不用写；不一样的，写一份对照表 `content/creatures/<名字>/models/<哪套>.json`（`rig/modelMap.ts`）：

```json
{
  "gltf": "models/old_drum.glb",
  "rest": { "ring_*.gap": 0.34, "arm_*.slide": 4.2 },
  "bones": { "gum_up": "jaw_up", "cap": "drum", "finger_l1_2": null },
  "turnOnly": ["whistle_*"],
  "carried": ["ash_*"]
}
```

- `rest`：模型静止时的样子，用怪物的通道说。老汽包静止时环缝开着、手伸在外面。
- `bones`：模型骨头 → 怪物骨头。同名的不写，`null` 是跟着自己的父骨头。
- `turnOnly`：只学转动，位置跟自己的父骨头。模型里挂的地方和怪物不一样时用。
- `carried`：整块挂在怪物的骨头上，用怪物的转轴。铰链装反了的盖子用。

**怪物骨架的长短照模型调**：关节对上以后，腿多长、胯在哪都听模型的，IK 在新长短上算，所以脚踩得准、关节不会扯开。模型缺的骨头照方块骨架的。

再在模型套装里把方块骨架换掉，键是方块骨架的配置路径：

```json
"replace": { "creatures/old_boiler/blockout": [{ "gltf": "models/old_drum.glb" }] }
```

没定稿的模型和套装都用 `_` 开头，不进仓库。

看效果分两步，显卡大家排队用，能不占就不占：

- 调的时候：`node tools/creatures/strip.ts --creature old_boiler --show 走路,漏热灰 --models _sculta`，在处理器上画连环图，正式模型、正式材质，一个动作二十来秒，存到 `output/strips/`。只看骨架用 `preview.ts`，更快。蒸汽这类粒子要看录像。
- 定了以后：同样的参数换成 `record.ts`，用真显卡录一次，存到 `output/clips/`。每段从歇着录到收住，时长自己算。

## 系统

| 阶段 | 做什么 |
| :-- | :-- |
| `fixed` | `ExhibitSystem` 换展台上的怪；`HerdSystem` 把场景和天气凑成 `Surroundings`，走一步，写回 `Transform`，`strike` 交给靶子 |
| `procedural` | `bodySystem` 插出这一帧的姿态，写进 `ModelInstance.pose`，摆好每个喷口，开关 `Emitter` |

身上的特效在总表 `emitters` 里写骨头、偏移、方向和效果名。`content/effects/` 里没有的先跳过，vfx 加了同名文件就自动出来。

随机一律来自 `context.random`；同一个种子，结果逐位相同。
