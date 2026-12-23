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
| `procedural` | 动画之后改 `ModelInstance.pose`（每个节点的局部位移、旋转四元数、缩放）。每帧开始时已恢复成静止姿势加动画，直接在上面改，不会累积：步足 IK、触腕链、眼睛盯人 |

- 雨什么时候来看 `weather.state.rain`；有没有被屋檐挡住，用场景里的 `Shelter` 盒子判断，不读显卡数据。
- 随机一律用 `context.random`。运行中的状态都放进组件，不要存在模块变量里：重新加载场景时组件会清空，模块变量不会，截图就不能重现。
- 在 `fixed` 阶段移动的实体加上 `Interpolated`，画面才不会一顿一顿。
- 截图会先不渲染地模拟 8 秒再停在指定时刻，状态机要能在 8 秒内进入该时刻应有的状态。
- 过路管、挂檐灯颈链、旧王的腕共用一套链条求解。
- 冒汽、喷水这类特效：给骨骼挂 `Emitter`，这里只管开关，长相归 vfx。
