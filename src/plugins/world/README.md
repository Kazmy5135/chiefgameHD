# 场景搭建与资产

把灰模变成成品：建筑、栈道、管线、灯具、道具，和它们的模型。整体画面像不像效果图，也归这里盯。

## 正式场景

`content/scenes/scald_eaves.json` 只写「哪件东西摆在哪」；每件东西自己带什么，写在 `content/prefabs/scald/` 里，一种一份：

| 预制体里有 | 组件 | 给谁用 |
| :-- | :-- | :-- |
| 模型和材质 | `Model` | 画面 |
| 灯、炉火 | `Light`，吊灯引用 `prefabs/lamp_amber`、`lamp_red` | 画面 |
| 管口漏汽、炉膛里的薄雾 | `Emitter`、`FogBank` | vfx |
| 屋檐能挡雨的范围 | `Shelter`，圆屋檐用几条盒子拼 | 玩法 |
| 能站的面 | `Walkable`，台面高 0.5，水下路 -0.12 | 怪物、第一人称 |
| 钉眼、管口、挂灯的梁 | `Slot` | 怪物 |

**换模型**：场景和预制体里一直写灰模的路径，别处不改。每套模型在 `content/model_sets/` 里有一份对照表，没列的仍用灰模：

```json
{
  "note": "谁做的、做到哪了",
  "replace": {
    "models/blockout/dome.glb": [{ "gltf": "models/scald/dome.glb" }, { "gltf": "models/scald/deck.glb" }],
    "models/blockout/walkway_0.glb": []
  },
  "add": { "scenes/scald_eaves": [{ "gltf": "models/scald/boardwalk.glb" }] }
}
```

- `replace`：一件灰模换成一件、几件，或者空着拿掉。每件可以带 `position`、`rotation`，都从原来那件的原点算起。
- `add`：往场景里另加几件，给几件灰模合成一件的模型用，从世界原点算起。
- **正式切换只改一处**：`content/model_sets/current.json` 的 `use`。
- 临时看：网址加 `?models=<套装名>`；对照效果图用 `pnpm review --models <套装名>`，几套可以并排比。
- 只在本机试、不进仓库的：模型放 `public/assets/models/local/`，对照表起名 `<名字>.local.json`，套装名就是 `<名字>.local`。这两处 git 都不收。
- 模型材质槽已经直接写配置名（`materials/iron_cast`）时不用管材质；用别的名字时加 `"materials": { "槽名": "materials/copper_aged" }`。

各套模型的原点、朝向都要和灰模一样。`Transform` 不动，轮廓就一直对得上效果图；`tests/scaldEaves.test.ts` 会查每个部件和灰模摆在同一处，还会沿设定里的几条路线走一遍，脚下断了就报错。

`placeholder_sovereign` 和 `placeholder_drum` 是两只 Boss 的占位，由 creatures 换掉。

`Slot` 的 `kind`：`wall_rivet` 墙上真铆钉之间的空当，`roof_rivet` 檐口，`pipe_mouth` 能钻进钻出的管口，`lamp_hook` 能挂的梁。前两个和假铆钉的行为配置一致。

## 对照效果图

```bash
export CHIEFGAME_CONCEPT_DIR=<效果图目录>
pnpm review                         # 五个机位截完比完，和上次记录比
pnpm review --shot 01_dry,02_rain   # 调的时候只看几个
pnpm review --record "换上正式穹顶"    # 比完把分数记进 docs/progress/，跟着提交
```

- 总表在 `output/review/scald_eaves_overview.jpg`：一行一个机位，实机、效果图、色差，左边是分数和变化，绿的变好，红的变坏。
- **平均色差**逐像素比；**大块色差**先平均成 40 像素的格子，只看光和颜色，调灯、雾、曝光时看它；**取样点**是 `notes.md` 里量好的那些颜色；**结构相似**看轮廓和纹理。
- 合并进 `main` 的改动动了画面，就跑一次并记录。分数只和同一画质档的上一条记录比。
- 分数只是线索：一团汽飘的位置不同就会扣分。最后以总表上肉眼看的为准。

## 灰模

布局数据在效果图目录的 `_blockout/layout.js`，用脚本转，不手抄。布局改了就重跑 `pnpm import-layout`，产出的文件不要手改：

| 产出 | 内容 |
| :-- | :-- |
| `content/cameras/scald_eaves.json` | 五个效果图机位、天气时刻、颜色取样点 |
| `content/scenes/scald_blockout.json` | 灰模场景，一个部件一个实体：`dome`、`shed`、`boiler_0`…… |
| `public/assets/models/blockout/*.glb` | 各部件的灰模，原点和朝向与 `layout.js` 一致 |

## 程序化模型

```ts
context.modelGenerators.register('pipe', {
  params: z.strictObject({ points: z.array(triple), radius: z.number() }),
  build: (params) => buildPipe(params),
});
```

- 重复的东西（铆钉、木板、桶）做成一个模型多处引用，引擎会自动合批。
- 资产大小、来源、LFS 的规矩见 docs/ARCHITECTURE.md 第 11 节。
