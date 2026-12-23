# 全局光照与反射

让间接光随天气变，檐下该暗的地方真的暗。阶段 `indirect`，预算 4.6 毫秒。

## 要交出的共享资源

| 名字 | 格式 | 要求 |
| :-- | :-- | :-- |
| `ambientOcclusion` | r8unorm，全分辨率或半分辨率 | 0 全挡 |
| `diffuseIndirect` | rgba16float | 间接辐照度 / π × `frame.exposure`，不乘底色 |
| `specularIndirect` | rgba16float | 反射方向的辐射亮度 × `frame.exposure`，不乘菲涅尔 |
| `irradianceR/G/B`、`irradianceVolume` | rgba16float 3D | L1 球谐，每色一张；雾、粒子、水面都靠它 |

不写就用引擎默认值，所以可以一项一项替换。半分辨率的结果自己上采样后再交。

## 示例

```ts
export const lightingGiPlugin: Plugin = {
  name: 'lighting-gi',
  setup: (context) => context.addFeature(createAmbientOcclusion()),
};

function createAmbientOcclusion(): RenderFeature {
  return {
    name: 'gi.ao',
    stages: {
      indirect: (graph) => {
        const output = graph.texture('gi.ao', { format: 'r8unorm', size: 'full' });
        graph.compute({
          name: 'gi.ao',
          shader: { path: 'plugins/lighting-gi/shaders/gtao.wgsl' },
          bindings: { output, params: { radius: 0.8 } }, // gDepth、gNormal 自动绑定
          dispatch: { over: output },
        });
        graph.shared.ambientOcclusion = output;
      },
    },
  };
}
```

## 建议顺序

1. GTAO。
2. 两级 BVH：底层按模型建一次，顶层每帧按实例重建。几何从 `ModelAsset` 的 `positions`、`indices` 取，命中材质用配置里的 `average`。
3. 探针网格，写 `irradiance*` 和 `diffuseIndirect`。用屋檐下的暗处验收漏光。
4. 屏幕空间反射（`hzb`、`previousHdr`），没命中用 BVH 补。

`frame.accumulation` 有值时场景静止，时域滤波改为求平均。自己创建、跨帧保留的缓冲（探针）在 `RenderFeature.reset` 里清掉；`graph.history` 的由引擎清。
