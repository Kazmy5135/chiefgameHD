# 主角的动作

读玩法的人物状态（`#game` 的 `hunter`），每个固定步走一遍骨架，画之前写进模型。**只出姿态，不改移动，不算伤害。** 换一个猎手只加数据，不改代码。

骨架、通道、关键姿态、弹簧、惯性化和怪物共用一份，只从 `creatures/kit.ts` 引。猎手没有行为状态机：玩法说在做什么，就摆什么。

## 一步里发生什么

```
站姿 → 走跑（节拍跟着脚）→ 淋雨、累 → 一次性动作      每层只盖自己写了的通道，换层惯性化过渡
  → 叠加：呼吸、重心、挨打、拖尾、看人 → 弹簧 → 摆骨头
  → 碰到地托起来 → 腿：踩住的脚钉在世界坐标上，够不着先抬脚跟、再降胯
  → 手：收武器、够把手、左手扶锤柄 → 布片、铁链
```

| 目录 | 管什么 |
| :-- | :-- |
| `stride/` | 步伐：什么时候迈哪只脚、落在哪、脚掌怎么滚 |
| `motion/` | 几层动作怎么叠 |
| `body/` | 身子：腿、手、重心、铁链，`figure.ts` 把它们串起来。不碰引擎，测试和离线出图直接用 |
| `bridge/` | 和引擎打交道的：组件、读玩法状态、给模型配骨架 |

## 数据，都在 `content/hunters/<谁>/`

- `body.json`：总表。每种手上的活用哪个站姿、步子的节奏、重心、铁链、收武器的地方。
- `actions.json`：每个动作的秒数，**玩法照它判定**：`hit` 打得中的一段，`next` 能接下一招，`cancel` 能被翻滚打断，`turn` 能跟着镜头转，`move` 自带的位移，`release`、`grab` 脱手、上肩，`safe` 打不着，`upper` 只动上半身。
- `motions.json`：姿态，**是生成的，不要手改**。改 `tools/hunter/poses/<谁>.json`，再跑 `node tools/hunter/buildMotions.ts <谁>`：稿子里手臂只写手在哪、柄朝哪，工具反求七个关节角。
- `rig.json`、`blockout.json`：通道和关节范围；骨架和方块人。
- `models/`：正式模型骨头不同名时的对照表，格式同怪物。

骨架上给别处挂东西的空节点：`socket_hammer`、`socket_hook`、`socket_shoulder`，都是 +Z 朝前。

## 看和查

```
node tools/hunter/preview.ts --show smash --view 65    # 方块人连环图，不用显卡，存到 output/hunter/
npx vitest run tests/hunter --maxWorkers=2             # 脚滑、穿地、骨头跳变、判定窗里锤头在不在身前
```

剧本在 `tools/hunter/scripts.ts`，出图和测试共用；加了动作会自动进测试。
