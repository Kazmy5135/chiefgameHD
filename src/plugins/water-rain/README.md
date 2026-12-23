# 水面与雨

沸腾泥沼的水面、黑雨、檐口滴水、水花，以及雨怎么改变表面。

| 阶段 | 做什么 | 预算（毫秒） |
| :-- | :-- | --: |
| `simulate` | 水波、气泡 | 0.2 |
| `shadows` | 挡雨深度图，写 `graph.shared.rainShelter`、`rainShelterView` | 0.1 |
| `surface` | 涟漪改 `gNormal` | 0.3 |
| `water` | 水面：折射、反射、焦散，改 `frame.targets.hdr` | 0.8 |
| `transparent` | 雨丝、水花、滴水 | 0.4 |

## 着色器钩子

所有材质写 GBuffer 前都会经过它。复制 `src/engine/shaders/hooks/surface_weather.wgsl` 的签名，自己实现后登记：

```ts
context.setShaderHook('SURFACE_WEATHER', 'plugins/water-rain/shaders/surface_weather.wgsl');
```

```wgsl
fn applyWeather(surface: Surface, input: SurfaceInput) -> Surface  // frame.wetness、frame.rain
```

变湿的做法：底色变暗、粗糙度降低，`surface.param` 填水膜厚度（着色模型 0）。檐下不该湿，用 `rain_shelter.wgsl` 的 `rainExposure(worldPosition)` 判断。

## 示例：画水面

```ts
water: (graph, frame) => {
  const background = graph.copy('water.background', frame.targets.hdr);
  const sceneDepth = graph.copy('water.sceneDepth', frame.targets.depth);
  graph.raster({
    name: 'water.surface',
    shader: { path: 'plugins/water-rain/shaders/water.wgsl' },
    bindings: { background, sceneDepth }, // hzb、lights、sunShadowMap 自动绑定
    color: [{ target: frame.targets.hdr }, { target: frame.targets.motion }],
    depth: { target: frame.targets.depth },
    draw: ({ encoder, setPipeline }) => {
      setPipeline({ shader: { path: 'plugins/water-rain/shaders/water.wgsl' } });
      encoder.draw(6);
    },
  });
}
```

## 示例：挡雨深度图

```ts
shadows: (graph, frame) => {
  // 反向深度：正交投影的远近对调
  const projection = mat4.ortho(-60, 60, -60, 60, 80, 0);
  const view = frame.createView({ position, view: mat4.lookAt(position, target, [0, 0, -1]), projection });
  const rainShelter = graph.texture('water.shelter', { format: 'depth32float', size: [2048, 2048] });
  graph.raster({
    name: 'water.shelter',
    shader: frame.scene.shaderFor('depth'),
    color: [],
    depth: { target: rainShelter, clear: 0 },
    frameGroup: view.frameGroup,
    draw: (pass) => frame.scene.draw(pass, { pass: 'depth', view }),
  });
  graph.shared.rainShelter = rainShelter;
  graph.shared.rainShelterView = { matrix: [...view.viewProjection] };
}
```

灰模场景里的 `water_placeholder` 是占位平面，做了水面就从场景里去掉它。

水面高度 y = 0。雨强、湿润、蒸汽只从 `frame.weather.state` / WGSL 的 `frame` 读，不自己计时。水面一定要写运动矢量，否则 TAA 会拖影。
