# 动画与怪物行为

九种怪物的行为、动作、程序动画。**加一种怪只加配置和模型，不改引擎，尽量也不改这里的代码。**

## 数据

`content/creatures/<名字>.json`：模型、材质、碰撞尺寸、状态机。状态机描述「什么条件下从哪个状态到哪个状态、播什么动作、做什么行为」；条件和行为是按名字登记的小函数，配置里组合。

## 接入

```ts
setup: (context) => {
  context.registerComponent(Creature); // 场景 JSON 里写 { "Creature": { "definition": "creatures/kettle_crab" } }
  context.systems.add({ name: 'creatures.behavior', phase: 'fixed', update: updateBehavior });
  context.systems.add({ name: 'creatures.chains', phase: 'procedural', update: solveChains });
}
```

| 阶段 | 做什么 |
| :-- | :-- |
| `fixed` | 状态机、移动、攻击判定；改 `Transform`，设 `Animator` 要播的动作 |
| `procedural` | 动画之后改 `Animator.pose`：步足 IK、触腕链、眼睛盯人 |

- 雨什么时候来看 `weather.state.rain`；有没有被屋檐挡住，用场景里的 `Shelter` 碰撞体判断，不读显卡数据。
- 随机一律用 `context.random.fork()`。
- 过路管、挂檐灯颈链、旧王的腕共用一套链条求解。
- 冒汽、喷水这类特效：给骨骼挂 `Emitter`，这里只管开关，长相归 vfx。
