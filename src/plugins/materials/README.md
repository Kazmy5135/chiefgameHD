# 材质库

设定里的 M1–M8（铸铁、赤铜板、黄铜件、防烫角质、湿肉、煮白的皮、观察窗玻璃、波纹铁皮），加上场景的木板、石头、泥。
**没有一块表面是均匀的**：粗糙度要有大块变化，边角磨亮，凹处积灰积锈。

## 两层

- **材质模型**：`shaders/*.wgsl`，在 `index.ts` 登记。少而通用，能靠参数和 define 覆盖一类表面。
- **材质配置**：`content/materials/*.json`，选一个模型填参数。加材质通常只加 JSON。

```ts
context.materialModels.register('aged_metal', {
  shader: 'plugins/materials/shaders/aged_metal.wgsl',
  params: { baseColor: [0.4, 0.2, 0.12], agedColor: [0.03, 0.02, 0.01], roughness: 0.5, wear: 0.5, scale: 2 },
  // 有贴图时：变量名 → 没指定时用什么、是不是颜色贴图
  textures: { baseColorMap: { fallback: 'white', srgb: true }, normalMap: { fallback: 'flatNormal' } },
});
```

```json
{ "model": "aged_metal", "params": { "wear": 0.7 }, "average": { "albedo": "#6e3420" } }
```

WGSL 写法见 docs/ARCHITECTURE.md 第 9 节。图案函数（锈、划痕、木纹）放 `shaders/lib/`，噪声用 `engine/shaders/noise.wgsl`。

- 干的样子归这里，湿的样子归 water-rain，不要在材质里做湿润。
- 图案按物体空间坐标 `input.localPosition` 或 UV 算，不要用世界坐标，否则怪物走动时花纹会游。
- 高频图案按 `input.footprint`（一个像素盖住多少米）淡出，否则远处会闪。
- 凹凸用 `fbmWithSlope` 算出高度的导数，交给 `applyHeightGradient`（按物体坐标）或 `applyHeightGradientUv`（按 UV）。不要对高度取 `dpdx`，斜纹会碎成点阵。
- 自发光单位是尼特。引擎会乘曝光。
- `standard`（引擎自带，贴图加参数）、`aged_metal`、`wood` 已经能用，效果是起步水平。灰模里没有正式材质的部件先用灰模自己的颜色，对应表在 `tools/importLayout.ts` 的 `MATERIALS`。
