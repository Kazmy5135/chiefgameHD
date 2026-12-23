# 场景搭建与资产

把灰模变成成品：建筑、栈道、管线、灯具、道具，和它们的模型。

## 灰模

布局数据在效果图目录的 `_blockout/layout.js`，用脚本转，不手抄。布局改了就重跑，产出的文件不要手改：

```bash
export CHIEFGAME_CONCEPT_DIR=<效果图目录>
pnpm import-layout
```

| 产出 | 内容 |
| :-- | :-- |
| `content/cameras/scald_eaves.json` | 五个效果图机位、天气时刻、颜色取样点 |
| `content/scenes/scald_blockout.json` | 灰模场景，一个部件一个实体：`dome`、`shed`、`boiler_0`…… |
| `public/assets/models/blockout/*.glb` | 各部件的灰模，原点和朝向与 `layout.js` 一致 |

**怎么往成品走**：把 `scald_blockout.json` 复制成 `scald_eaves.json`，之后一件件把 `Model` 换成正式模型，`Transform` 不动，轮廓就一直对得上效果图。`placeholder_sovereign` 和 `placeholder_drum` 是两只 Boss 的占位，由 creatures 换掉。

对图：

```bash
pnpm shot --scene scald_eaves --shot 01_dry && pnpm compare --scene scald_eaves --shot 01_dry
```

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
- 能躲雨的地方要另放 `Shelter` 盒子，怪物行为用它。
- 灯具做成预制体，模型、`Light`、发光材质放在一起。
- 资产大小、来源、LFS 的规矩见 docs/ARCHITECTURE.md 第 11 节。
