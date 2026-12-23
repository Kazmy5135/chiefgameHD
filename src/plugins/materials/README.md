# 材质库

设定里的 M1–M8（铸铁、赤铜板、黄铜件、防烫角质、湿肉、煮白的皮、观察窗玻璃、波纹铁皮），加上场景的木板、石头、焦油、泥、绳索、灯。
**没有一块表面是均匀的**：粗糙度有大块变化，边角磨亮，凹处积灰积锈，顺着重力往下淌。

材质名、模型要导出什么数据：[content/materials/README.md](../../../content/materials/README.md)。

## 三层

| 层 | 在哪 | 什么时候动它 |
| :-- | :-- | :-- |
| 材质配置 | `content/materials/*.json` | 加材质通常只加这个 |
| 材质模型 | `shaders/*.wgsl` 加 `models/*.ts` 里的默认参数 | 现有九个模型的层次搭不出来时 |
| 共用层和图案 | `shaders/layers/`、`shaders/lib/` | 好几种材质都要的新痕迹 |

| 模型 | 用来做 |
| :-- | :-- |
| `layered_metal` | 铸铁、铜、黄铜、铁皮、搪瓷、烧红的铁 |
| `keratin` | 甲壳、足、钳 |
| `flesh` | 湿肉、膜囊、煮白的皮 |
| `glass` | 观察窗、玻璃管、灯罩 |
| `eye`、`flame` | 眼珠、灯火 |
| `timber`、`fiber` | 焦木、绳索 |
| `mineral` | 石头、泥、焦油、橡胶 |

## 一个像素怎么算出来

```
SurfaceInput ─ siteOf ─→ Site      位置、朝向、曲率、遮蔽、部位（顶点色解码只在这里）
Site ─ readTraces ─→ Traces        斑驳、碎片、流痕、划痕：各层共用，每像素只读一次
bareFinish → applyRelief → applyPaint → applyOxide → applyRuns → applyWear → applyGrime → applyDust
Finish ─ finishSurface ─→ Surface  法线、粗糙度抗闪、遮蔽（写引擎字段只在这里）
```

每层都是 `fn applyX(finish, site, traces, …) -> Finish`，次序就是现实里先后发生的次序。加一层：在 `layers/` 写一个这样的函数，参数用一个小结构体，在需要它的模型里插一行。

- **覆盖率有准数**：`coverage(signal, 0.1, …)` 正好盖住一成。前提是 `signal` 拉平过直方图（`Traces` 的前六项都是）。
- **远处不闪**：贴图都有 mip；图案比像素小时 `coverage` 返回平均值；`Relief.variance` 把缩小后丢掉的起伏加回粗糙度。
- 图案按物体空间或 UV 算，不用世界坐标，否则怪物走动时花纹会游。
- `timber`、`mineral`、`fiber` 的 B、A 顶点色另有含义，读出来以后要清零再交给共用层。

## 贴图

`public/assets/materials/` 全部由脚本生成，配方在 `tools/materials/recipes/`。同样的代码生成逐字节相同的图。

```bash
node tools/materials/generateTextures.ts             # 全部，一分多钟
node tools/materials/generateTextures.ts horn wood   # 只生成这几张
```

- 起伏贴图：RG 坡度，B 高度，A 坡度平方的一半。
- `grunge`：大斑驳、云状、细颗粒、碎片。`flow`：宽水渍、细流线、划痕、拉丝，+V 是往下。
- 纹理顺着贴图自己的 V 画；网格是 U 顺着长边，`sampleAlongUv` 负责对调，别处不用管。

## 边界

- 干的样子归这里，湿的样子归 water-rain，不要在材质里做湿润。
- 自发光单位是尼特，引擎会乘曝光。
