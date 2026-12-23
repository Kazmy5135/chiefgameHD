# 粒子与体积特效

蒸汽、烟、火星、墨雾；体积雾和光柱。雨丝和水花不在这里，归 water-rain。

| 阶段 | 做什么 | 预算（毫秒） |
| :-- | :-- | --: |
| `simulate` | 粒子模拟（计算着色器） | 0.2 |
| `volumetrics` | 视锥体素雾：注入、积分、贴到画面，写 `graph.shared.fogVolume` | 0.9 |
| `transparent` | 画粒子，改 `frame.targets.hdr` | 0.5 |

## 数据

`content/effects/<名字>.json` 描述一种特效；场景和怪物用组件引用：

```json
{ "Emitter": { "effect": "effects/steam_vent", "rate": 1.0, "active": true } }
```

## 注意

- 体素雾按 `gDepth` 贴到不透明物上；粒子自己调用 `fog.wgsl` 的 `applyFog`，否则远处粒子会浮在雾前面。
- 蒸汽要受光：直接光用 `lights.wgsl`、`shadows.wgsl`，间接光用 `indirect.wgsl` 的 `sampleIrradiance`。
- 软边用 `gDepth`。一次画整屏的大粒子很贵，先用体素雾表现大团蒸汽，粒子只管有形状的。
- 雾的浓度、高度、颜色、风从 `frame` 读。
- 模拟的随机数用 `frame.frameIndex` 和粒子编号算，粒子池在 `RenderFeature.reset` 里清空，截图才能重现。
