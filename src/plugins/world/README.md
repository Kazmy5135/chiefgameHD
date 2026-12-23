# 场景搭建与资产

把灰模变成成品：建筑、栈道、管线、灯具、道具，和它们的模型。

## 灰模

布局数据在效果图目录的 `_blockout/layout.js`，用脚本转，不手抄：

```bash
node tools/importLayout.ts <layout.js 的路径>
```

它产出 `content/cameras/scald_eaves.json`（效果图机位）、`content/scenes/scald_eaves.json` 和灰模 GLB。布局改了就重跑，机位不要手改。

## 程序化模型

```ts
context.modelGenerators.register('pipe', {
  params: z.strictObject({ points: z.array(triple), radius: z.number() }),
  build: (params) => buildPipe(params),
});
```

场景里引用：

```json
{ "Model": { "generator": "pipe", "params": { "radius": 0.3 }, "materials": { "default": "materials/copper_aged" } } }
```

- 重复的东西（铆钉、木板、桶）做成一个模型多处引用，引擎会自动合批。
- 能躲雨的地方要另放 `Shelter` 碰撞体，怪物行为用它。
- 灯具做成预制体，模型、`Light`、发光材质放在一起。
- 资产大小、来源、LFS 的规矩见 docs/ARCHITECTURE.md 第 11 节。
