# 玩法的状态和事件

玩法（`src/play/`）写，界面、声音、动作、特效只读。大家都只认这里，互相不引用。从 `#game` 引入。

```ts
import { gameState, GameEventReader } from '#game';

class Something implements System {
  private readonly events = new GameEventReader(); // 每个听的人自己留一个
  update({ world }: SystemContext): void {
    const game = gameState(world); // 不在玩（参观、看怪、截图）时没有
    if (!game) return;
    for (const event of this.events.read(world)) if (event.type === 'hit') this.spark(event);
  }
}
```

- 状态是活的：对象不换，里面的数每个固定步（1/60 秒）改。要留着比较的自己抄。
- 事件不会漏，重来以后也接得上。要用 `animation`、`procedural`、`late` 阶段的系统读：每帧一次，在固定步之后，打中当帧就能出效果。
- 字段的含义写在 `state.ts` 和 `events.ts` 的注释里。缺什么找玩法主程加，不要自己猜着算。

| 谁 | 写在哪 | 读什么 |
| :-- | :-- | :-- |
| 界面 | `src/app/ui/game/index.ts` 的 `createGameUi(host, controls)` | `controls.state`、`controls.takeEvents()`；按钮调 `controls` 的方法 |
| 声音 | `src/plugins/audio/` | 事件，加上 `sky`、`hunter`、`camera`、`timeScale`、`mode` |
| 主角动作 | `src/plugins/hunter/` | `hunter`：`action`、`locomotion`、`aim`、`hook`、`carrying` |
| 特效 | `src/plugins/vfx/` | 事件 `hit` `clang` `cut` `hook` `cable`；钩链看 `hunter.hook` |

**文案**一律给编号（`objective`、`verb`、`kind`、`line`、`tip`），中文在 `content/ui/`，归界面。

**主角的身体**在 `content/prefabs/hunters/barto.json`，挂 `HunterBody` 和 `Model`，父实体是 `hunter.entity`（脚底在原点，正前方 +Z）。位置和朝向归玩法，动作只摆骨头，不挪实体。

**动作的秒数**写在 `content/hunters/barto/actions.json`，归主角动作；玩法照它判定、照它推进 `action.elapsed`，动作照 `action.elapsed` 摆姿势，不自己计时，顿帧和打断才跟得上。`action.id` 变了就是换了动作。
