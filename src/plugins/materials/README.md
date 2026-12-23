# 材质库

设定里的 M1–M8（铸铁、赤铜板、黄铜件、防烫角质、湿肉、煮白的皮、观察窗玻璃、波纹铁皮），加上场景的木板、石头、焦油、泥、绳索、灯。
**没有一块表面是均匀的**：粗糙度有大块变化，边角磨亮，凹处积灰积锈，顺着重力往下淌。

材质名、模型要导出什么数据：[content/materials/README.md](../../../content/materials/README.md)。

## 三层

| 层 | 在哪 | 什么时候动它 |
| :-- | :-- | :-- |
| 材质配置 | `content/materials/*.json` | 加材质通常只加这个 |
| 材质模型 | `shaders/*.wgsl` 加 `models/*.ts` 里的默认参数 | 现有十一个模型的层次搭不出来时 |
| 共用层和图案 | `shaders/layers/`、`shaders/lib/` | 好几种材质都要的新痕迹 |

| 模型 | 用来做 |
| :-- | :-- |
| `layered_metal` | 铸铁、铜、黄铜、铁皮、搪瓷、烧红的铁 |
| `keratin` | 甲壳、足、钳 |
| `flesh` | 湿肉、膜囊、煮白的皮 |
| `fabric` | 衣服：皮、粗布、针织、毛发；`fuzz` 为 0 是皮革 |
| `skin` | 人的皮肤，带胡茬 |
| `glass` | 观察窗、玻璃管、灯罩 |
| `eye` | 眼珠 |
| `flame`、`ember` | 灯火、炉膛里的炭火 |
| `timber`、`fiber` | 焦木、绳索 |
| `mineral` | 石头、泥、焦油、橡胶 |
| `foliage` | 草叶、芦苇 |

## 一个像素怎么算出来

```
SurfaceInput ─ siteOf ─→ Site      位置、朝向、曲率、遮蔽、部位（模型数据只在这里和 bake.wgsl 读）
Site ─ readTraces ─→ Traces        斑驳、碎片、流痕、划痕：各层共用，每像素只读一次
bareFinish → applyRelief → applyPaint → applyOxide → applyRuns → applyWear → applyGrime → applyDust
Finish ─ finishSurface ─→ Surface  法线、粗糙度抗闪、遮蔽（写引擎字段只在这里）
```

每层都是 `fn applyX(finish, site, traces, …) -> Finish`，次序就是现实里先后发生的次序。加一层：在 `layers/` 写一个这样的函数，参数用一个小结构体，在需要它的模型里插一行。

- **覆盖率有准数**：`coverage(signal, 0.1, …)` 正好盖住一成。前提是 `signal` 拉平过直方图（`Traces` 里除了划痕和拉丝都是）。
- **远处不闪**：贴图都有 mip；图案比像素小时 `coverage` 返回平均值；`Relief.variance` 把缩小后丢掉的起伏加回粗糙度。
- 图案按物体空间或 UV 算，不用世界坐标，否则怪物走动时花纹会游。
- **烘焙贴图**：模型自带法线和遮罩时，引擎打开 `BAKED`，`bake.wgsl` 改从贴图读，其余代码不变。`Site.normal` 已经含烘焙法线，低模的硬边不会切断花纹。
- **过热、瞳孔、亮度**跟着实体走：只在 `state.wgsl` 里读 `instanceParams`。
- **锈水从哪淌下来**：`seepageAbove` 在图集里沿重力往上取两次拉长的采样，看上方 0.8 米内有没有缝和铆钉。
- **近看的细颗粒**：`applyDetail` 按米铺一张小周期的起伏图（铁和铜是橘皮，石头是砂粒，木头用自己的木纹），只动法线和粗糙度。一颗缩到一个像素左右就淡掉，再远不采样。强弱跟着大斑驳走，看不出重复。
- **淋湿以后变黑**：水雨插件把不金属又粗糙的表面当成会吸水的料压暗。铁上的薄锈用 `oxideThin`，不然雨后结成一块块黑斑。
- **随风摆**：`foliage` 登记了 `displaces`，幅度和周期是 `swayReach`、`swayPeriod`。
- **流痕要成簇**：直接用 `traces.runs` 是一排等距的竖条，像木板缝；经过 `clustered` 才有疏有密。
- 有木纹走向的料用 `sampleAlongGrain` 取斑驳，再交给 `tracesFrom`；其余用 `readTraces`。
- `timber`、`mineral`、`fiber` 的 B、A 顶点色另有含义，读出来以后要清零再交给共用层。

## 贴图

`public/assets/materials/` 全部由脚本生成，配方在 `tools/materials/recipes/`。同样的代码生成逐字节相同的图。

```bash
node tools/materials/generateTextures.ts             # 全部，一分多钟
node tools/materials/generateTextures.ts horn wood   # 只生成这几张
```

- 起伏贴图：RG 坡度，B 高度，A 坡度平方的一半。
- `grunge`：大斑驳、云状、细颗粒、碎片。`flow`：宽水渍、细流线、划痕、拉丝，+V 是往下。
- `vessels`：血管网、毛细血管、眼白血丝（+V 朝虹膜外）、晕开的影子。灯囊、皮、眼珠共用。
- 纹理顺着贴图自己的 V 画；网格是 U 顺着长边，`sampleAlongUv` 负责对调，别处不用管。

## 看效果

陈列场景 `material_gallery`：每种材质一个球加一个带棱角的件，由 `samples/` 里的 `material_sample` 生成，遮罩照导出约定现算。

```bash
pnpm shot --scene material_gallery --shot metal_close --quality high
```

## 边界

- 干的样子归这里，湿的样子归 water-rain，不要在材质里做湿润。
- 自发光单位是尼特，引擎会乘曝光。
