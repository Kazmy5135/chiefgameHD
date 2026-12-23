# 沸雨檐城 · 引擎架构

浏览器里实时渲染的 3D 场景。TypeScript + WebGPU + 手写 WGSL，不用现成渲染引擎。
目标：桌面 Chrome / Edge，RTX 3060 Ti，1920×1080，60 帧。

想直接开工，先看[六个插口](#六个插口)，再看[开工步骤](#开工步骤)。

---

## 1. 总规则

- **单位**：米、秒、千克。配置里的角度用度，代码里用弧度。
- **坐标**：右手系，**+Y 向上**。水面和地面多高由场景定，见[高低](#高低)。角色和模型的正前方是 **+Z**（与 glTF 一致），相机看向自己的 **-Z**。
- **旋转**：配置里写欧拉角 `[x, y, z]`，顺序 XYZ（与 three.js 默认一致）；运行时是四元数 xyzw。
- **矩阵**：列主序，`clip = projection * view * world * position`。
- **深度**：反向，`depth32float`，近平面 1，无穷远 0。没画到东西的地方是 0，也就是天空。
- **UV 和屏幕坐标**：原点在左上。
- **颜色**：线性 Rec.709 计算。配置里的 `#rrggbb` 是 sRGB，读入时转线性。底色贴图用 `-srgb` 格式，其余贴图是线性。
- **光的单位**：主光勒克斯（lx），局部灯坎德拉（cd），自发光和天空尼特（nt），曝光 EV100。
- **预曝光**：凡是写进 HDR 纹理的颜色都已经乘过 `frame.exposure`，数值落在 0 到几十之间，时域滤波才稳。自己写颜色的 shader 必须乘。
- **确定性**：随机数用 `Random`，天气是时间的纯函数。同一个种子、机位、时刻，截出来的图逐像素一样，`pnpm check` 会验。跨帧状态放组件或 `graph.history`；自己持有的缓冲在 `RenderFeature.reset` 里清；放到 Worker 里算的东西在 `RenderFeature.prepare` 里等齐。

## 2. 分层和目录

依赖只能往下指，ESLint 会拦。

```
src/app/        入口：组装引擎和插件、网页界面、镜头操作、读网址参数、截图接口
src/play/       玩法：人物、武器、互动、流程；读 src/plugins/ 里怪物的状态
src/plugins/    插件，互不引用，只从 #engine 和 #game 引入
src/game/       玩法的状态和事件：玩法写，界面、声音、动作、特效读，见 src/game/README.md
src/engine/     引擎，不认识任何插件
  core/         时钟（固定步）、随机数
  ecs/          实体、组件、系统
  gpu/          设备、着色器预处理与反射、管线缓存、耗时统计
  graph/        渲染图
  render/       渲染流程：视角、GBuffer、阴影、光照、TAA、后处理、材质
  shaders/      共用 WGSL
  assets/       glTF 和贴图加载，模型的统一格式
  animation/    动画采样、混合、蒙皮矩阵
  weather/      天气时间轴
  scene/        场景与预制体加载、变换层级、内置组件
  debug/        调试面板、自由相机
content/        全部 JSON 配置：场景、预制体、材质、天气、调色、机位、怪物
public/assets/  二进制资产（Git LFS）
tools/          命令行：截图、对比、检查、资产转换
tests/          单元测试
```

**为什么这样分**：五六个会话同时改代码，冲突多半来自共用文件。每个插件只动自己的目录和自己那部分 `content/`，引擎的公共接口集中在 `src/engine/index.ts` 一处，改它要先说。

## 3. 技术选择和理由

| 选择 | 理由 | 没选什么 |
| :-- | :-- | :-- |
| 延迟着色 + 分簇灯光 | 灯多、材质多、屏幕空间效果多，都要 GBuffer | 前向：每个效果都要重算表面 |
| 计算着色器做光照和后处理 | 不受图元限制，可一次写多张目标 | 全屏三角形只留给上屏和天空 |
| TypeScript 6.0 | typescript-eslint 还不支持 7 | |
| 数学 wgpu-matrix，glTF 解析 glTF-Transform，配置校验 zod | 都小而成熟；glTF-Transform 在工具侧也能用 | 自己写解析器没有收益 |
| 浏览器自动化 playwright-core + 本机 Chrome | 无头模式也用真显卡，不弹窗、不抢鼠标 | |
| three.js **只在 `tools/` 里**用来执行灰模脚本 | 灰模是 three.js 写的，执行它比手抄准确 | 运行时不含它 |

### 光照路线

场景的特点：阴天主光很弱，画面靠灯和间接光撑着；到处是几厘米厚的铁皮、屋檐；雨一来全场变湿，反射极多；天气每 90 秒变一轮，所以**光照不能烘死**。

| 部分 | 做法 | 归谁 |
| :-- | :-- | :-- |
| 主光 | 4 级级联阴影，旋转圆盘采样，TAA 收噪点 | 引擎 |
| 局部灯 | 点光、聚光、矩形面光；16×9×24 分簇，每簇 256 位掩码；重要的灯有阴影，灯和照得到的东西都没动就沿用上次画的 | 引擎 |
| 漫反射全局光照 | **探针网格 + 计算着色器里的软件光追（两级 BVH）**，每帧更新一部分，探针存带深度的可见性来挡漏光 | lighting-gi |
| 近处细节 | 屏幕空间环境遮蔽（GTAO），补探针分辨率够不到的接触阴影 | lighting-gi |
| 反射 | 屏幕空间追踪 → 没命中就用同一套 BVH 追 → 粗糙或太远用探针兜底；大水面可加平面反射 | lighting-gi、water-rain |
| 体积光 | 视锥体素雾，读主光阴影和分簇灯光 | vfx |
| 截图档 | 同一套代码，时间静止后累积 128 帧抖动求平均 | 引擎 |

**为什么用 BVH，不用距离场**：距离场的体素一般在 10 到 20 厘米，本场景的屋檐、铁皮、木板只有 3 到 10 厘米，光会直接漏过去，而「檐下是暗的」正是画面的关键。BVH 用真三角形，不会漏。代价是追踪更慢，所以只追低模代理，每帧射线数有上限。

**为什么不只用屏幕空间全局光照**：灯经常在画面外，屏幕空间拿不到，一转镜头亮度就跳。

## 4. 一帧的流程

```
固定步（0–5 次，每次 1/60 秒）  行为、位移
animation → procedural → late   动画、IK、变换层级、蒙皮矩阵、相机
提取                             ECS → 实例数组、灯光数组
渲染图                           按下表的阶段登记 pass → 剔除 → 分配纹理 → 录制 → 提交
```

每个阶段里引擎的 pass 先登记，插件的随后，按 `src/plugins/index.ts` 的顺序。

### 阶段和预算（high 档，1080p，毫秒）

| 阶段 | 内容 | 归谁 | 预算 |
| :-- | :-- | :-- | --: |
| simulate | 蒙皮 | 引擎 | 0.3 |
| | 云层天空，每帧画 1/256 | 引擎 | 0.5 |
| | 粒子、水波模拟 | vfx、water-rain | 0.4 |
| shadows | 主光级联 | 引擎 | 1.2 |
| | 局部灯阴影 | 引擎 | 0.8 |
| | 挡雨深度图（场景不动就不重画） | water-rain | 0.1 |
| geometry | GBuffer | 引擎 | 1.5 |
| surface | 深度金字塔、分簇 | 引擎 | 0.3 |
| | 涟漪、贴花 | water-rain | 0.3 |
| indirect | 探针光追和更新 | lighting-gi | 2.0 |
| | 环境遮蔽 | lighting-gi | 0.6 |
| | 反射 | lighting-gi | 2.0 |
| lighting | 直接光、合成、天空 | 引擎 | 1.3 |
| water | 水面 | water-rain | 0.8 |
| volumetrics | 体积雾 | vfx | 0.9 |
| transparent | 粒子、雨丝、玻璃 | vfx、water-rain | 0.9 |
| post | TAA、泛光、色调映射 | 引擎 | 1.1 |
| **合计** | | | **15.0** |

16.6 毫秒里留 1.6 毫秒余量。各人盯自己那几行，调试面板有逐 pass 耗时；超了先降自己的。

## 5. 渲染图

代码在 `src/engine/graph/`。每帧新建一张图，按顺序登记 pass。

```ts
stages: {
  indirect: (graph, frame) => {
    const ao = graph.texture('gtao', { format: 'r8unorm', size: 'half' });
    graph.compute({
      name: 'gi.gtao',
      shader: { path: 'plugins/lighting-gi/shaders/gtao.wgsl' },
      bindings: { output: ao, params: { radius: 0.8, steps: 4 } },
      dispatch: { over: ao },
    });
    graph.shared.ambientOcclusion = ao;
  },
}
```

要点：

- **绑定按变量名**。`bindings` 的键就是 WGSL 里 `@group(1)` 的变量名。普通对象会按结构体成员名打包成 uniform，写错名字当场报错。
- **没写的名字到共享资源里找**。着色器里声明 `var gDepth: texture_depth_2d;` 就自动绑上深度。
- **读写关系由着色器推出来**，不用手写。没人用的 pass 不会执行。
- 三种 pass：`compute`、`fullscreen`、`raster`。边读边写同一张图时先 `graph.copy`。
- 跨帧纹理用 `graph.history(名字, 描述)`，写 `current`、读 `previous`，`valid` 为假时 `previous` 没有内容。
- 只比较深度、不写深度的 pass 用 `depth: { target, readOnly: true }`，这时可以同时把同一张图当 `gDepth` 采样。
- **换视角画场景**：`const view = frame.createView(camera, { width, height })`，尺寸是目标的像素大小。画 `forward` 时灯的格子要跟着换：`bindings: { clusters: frame.clusterLights(graph, view) }`。
- 只画静物的图不用每帧重画：`frame.scene.staticVersion` 没变就能沿用。出现以后动过一次、或带蒙皮的，都不算静物。
- pass 名写成「模块.步骤」，如 `water.surface`；同名会合并计时。

### 管线提前编好

现编一条管线要几十到几百毫秒，会顿一下，所以都在第一次用到之前在后台编：

- 开场第一帧登记过的 pass，引擎等它们全部编好才画，这期间页面照常响应。
- 新出现的材质，引擎在它的模型就绪之前把各 pass 的管线编好，不用管。
- 平时不登记的 pass（有了粒子、下了暴雨、有人蹚水才有），要在自己的 `RenderFeature` 里写 `rehearse(graph, frame)`，照最全的样子登记一遍。这张图不会执行，只用来编管线；`raster` 的 `draw` 会被调一次，里面的 `setPipeline` 要走到，不能先因为没东西可画就返回。`context.isRehearsal` 为真就是在走这一遍。

用 `pnpm stalls` 查有没有漏：它按真人那样打开页面、换机位、换天气、挨个出怪，报最长的停顿，并列出进场以后才编的管线。

### 显存

**单个纹理或缓冲不要超过 32 MB**（1080p 的 rgba16float 是 16 MB）。实测这台机器开着别的程序时，更大的资源会被系统放进内存，读写从 200 GB/s 掉到 3.5 GB/s，一次清空就要几毫秒。要更大的数据就拆成几个资源。截图档不管帧率，可以超。

**只有换世界、换画质会重开页面**，所以模型、贴图、材质和管线的缓存只加不减，不用管释放；同一页里只在一个世界内走动。以后要做不刷新的传送，先给这几张缓存加上释放。

实体自己占的显存要还：怪一只只地换，每只的蒙皮缓冲都是新建的。运行时组件占着显存时，给 `defineRuntimeComponent` 传归还的函数，实体移走后引擎在两帧之间调它。

### 绑定约定

| 组 | 用途 | 谁来绑 |
| --: | :-- | :-- |
| 0 | `Frame` uniform 和公用采样器 | 渲染图 |
| 1 | pass 的资源 | 渲染图，按名字 |
| 2 | 材质参数和贴图 | 引擎的场景绘制 |
| 3 | 实例数据 | 引擎的场景绘制 |

组 1 里 0–99 号归各 pass 自己用；`engine/shaders/` 下的共用文件声明绑定时从 100 起，已占用的号见各文件开头。

### 共享资源

这些名字全引擎通用。**提供者**每帧写入 `graph.shared`；没有插件提供时，引擎给一个中性的默认值，所以任何插件缺席画面都不会坏。

| 名字 | WGSL 类型 | 内容 | 提供者 |
| :-- | :-- | :-- | :-- |
| `gDepth` | `texture_depth_2d` | 反向深度 | 引擎 |
| `gAlbedo` `gNormal` `gMaterial` `gMotion` `gEmissive` | `texture_2d<f32>` | 见下一节 | 引擎 |
| `hzb` | `texture_2d<f32>` | 深度金字塔，每级取**最近**（最大值），r32float | 引擎 |
| `previousHdr` | `texture_2d<f32>` | 上一帧的场景颜色（抗锯齿之后、泛光之前） | 引擎 |
| `lights` | `array<Light>` 只读存储 | 局部灯 | 引擎 |
| `clusters` | `array<vec4u>` 只读存储 | 每簇两个 vec4u，共 256 位灯光掩码 | 引擎 |
| `sunShadowMap` `sunShadow` | `texture_depth_2d_array`、uniform | 主光级联 | 引擎 |
| `localShadowMap` `localShadows` | `texture_depth_2d_array`、只读存储 | 局部灯阴影 | 引擎 |
| `skyMap` `skyMapPrevious` `skyBlend` | `texture_2d<f32>` ×2、uniform | 朝上半球的云层天空，新旧两张慢慢过渡 | 引擎 |
| `irradianceR` `irradianceG` `irradianceB` `irradianceVolume` | `texture_3d<f32>` ×3、uniform | 全场辐照度，L1 球谐；给雾、粒子、水面、半透明物用 | lighting-gi；默认由天空色算出 |
| `ambientOcclusion` | `texture_2d<f32>` | 0 全挡，1 不挡 | lighting-gi；默认全 1 |
| `diffuseIndirect` | `texture_2d<f32>` | 白色漫反射表面会发出的间接光，已预曝光，未乘底色 | lighting-gi；默认采样 irradiance 体 |
| `specularIndirect` | `texture_2d<f32>` | 反射方向来的光，已按粗糙度滤好、已预曝光，未乘菲涅尔 | lighting-gi；默认是天空 |
| `rainShelter` `rainShelterView` | `texture_depth_2d`、uniform | 从雨来的方向看下去的深度，判断某点有没有被屋檐挡住 | water-rain；默认全场露天 |
| `fogVolume` | `texture_3d<f32>` | rgb 是到该距离为止散射进来的光，a 是透过率 | vfx；默认无雾 |

读这些资源请用配好的函数，不要自己解码：`shadows.wgsl`、`lights.wgsl`、`incident_light.wgsl`、`indirect.wgsl`、`sky.wgsl`、`fog.wgsl`、`rain_shelter.wgsl`、`gbuffer.wgsl`。

## 6. GBuffer

每像素 24 字节，1080p 约 50 MB。

| 纹理 | 格式 | r | g | b | a |
| :-- | :-- | :-- | :-- | :-- | :-- |
| `gAlbedo` | rgba8unorm-srgb | 底色 | | | 材质自带的遮蔽 |
| `gNormal` | rg16snorm | 世界法线，八面体编码 | | | |
| `gMaterial` | rgba8unorm | 粗糙度（感知） | 金属度 | 着色模型的参数 | 着色模型编号 / 255 |
| `gMotion` | rg16float | 本帧 UV 减上一帧 UV，不含抖动 | | | |
| `gEmissive` | rg11b10ufloat | 自发光，已预曝光 | | | |
| `gDepth` | depth32float | 反向深度 | | | |

法线用 16 位而不是常见的 10 位：湿铜和水膜的反射很锐，10 位会看出一圈圈台阶。

| 编号 | 着色模型 | 参数 b 的含义 |
| --: | :-- | :-- |
| 0 | standard | 水膜厚度：在原表面上再加一层光滑水膜，湿木板、湿铁靠它 |
| 1 | subsurface | 透光强度：角质边沿、湿肉、皮肤 |
| 2 | cloth | 绒毛强度：衣物 |

## 7. 着色器

- WGSL 放在使用它的模块旁边的 `shaders/`，共用的在 `src/engine/shaders/`。路径从 `src/` 算起。
- 预处理只有 `#include "路径"`、`#if NAME`、`#if !NAME`、`#else`、`#endif`，以及 define 按整词替换。同一文件只展开一次。
- 每个能单独编译的文件自己 include 用到的东西，不依赖别人先 include。
- 有入口的文件都会被 `pnpm check` 编译一遍。带 define 的在文件开头写明要编译哪些组合，每行一种：`// check: SHADOW_SAMPLES=4 ALPHA_MASK=true`；不写就按没有 define 编译。
- 开发时改 WGSL 立即生效；编译出错会在控制台指回源文件行号，画面保留旧的。
- 相同的数学只写一处：噪声在 `noise.wgsl`，BRDF 在 `brdf.wgsl`，采样序列在 `sampling.wgsl`。要新函数先搜，没有再加到这里。

共用文件：`frame` 每帧参数和坐标变换 · `math` · `noise` · `tiling_noise` 首尾相接的噪声，烘贴图用 · `color` · `sampling` · `brdf` · `gbuffer` 编解码 · `surface` 表面结构 · `lights` 分簇和遍历 · `shadows` · `shading` 给一个表面算全部直接光 · `incident_light` 任意一点收到的灯光，雾、雨丝、水花用 · `indirect` · `fog` · `sky` 天空：背景和镜面反射用 `skyRadiance`，照亮东西用 `skyGradient` · `sky_mapping` · `rain_shelter` · `fullscreen`。

## 8. 数据驱动

`content/` 下全是 JSON，用 zod 校验，出错会说是哪个文件哪个字段。引用时不带扩展名。

| 目录 | 内容 | 归谁 |
| :-- | :-- | :-- |
| `scenes/` | 场景：用哪套天气、调色、机位，摆哪些实体 | world |
| `prefabs/` | 预制体：一组可复用的实体 | world；灯具、道具 |
| `cameras/` | 每个场景的机位，含对应效果图的文件名 | world |
| `materials/` | 材质：选一个材质模型，填参数和贴图 | materials |
| `weather/` | 一轮天气的关键帧 | 引擎；数值跟着设定走 |
| `looks/` | 调色：对比、饱和、冷暖、泛光、暗角 | 引擎 |
| `creatures/` | 怪物：模型、动作、行为、参数 | creatures |
| `effects/` | 粒子和蒸汽 | vfx |

```jsonc
// content/scenes/test_bench.json 节选
{
  "weather": "weather/scald_cycle",
  "look": "looks/amber_and_ash",
  "cameras": "cameras/test_bench",
  "entities": [
    {
      "name": "copper_ball",
      "components": {
        "Transform": { "position": [0, 0.6, 0] },
        "Model": { "generator": "sphere", "params": { "radius": 0.6 }, "materials": { "default": "materials/copper_aged" } }
      }
    },
    { "name": "lamp", "prefab": "prefabs/oil_lamp", "components": { "Transform": { "position": [2, 2.6, 0] } } }
  ]
}
```

预制体里可以有 `children`；引用处写的组件会覆盖预制体里的同名字段。

### 引擎自带的组件

| 组件 | 作用 |
| :-- | :-- |
| `Transform` | 位置、旋转、缩放，相对父实体 |
| `Model` | 画一个模型：`gltf` 或 `generator` 二选一，`materials` 按名字替换材质 |
| `Animator` | 播放和混合模型自带的动画，姿态可被 procedural 阶段的系统改写 |
| `Light` | `point`、`spot`、`rect`，强度坎德拉，可开阴影、可闪烁；灯罩或炉口本身看得见时把 `specular` 设 0，免得和反射重一次 |
| `Attachment` | 跟着父实体模型里的某根骨头走：`{ "node": "hand_r" }`，写在子实体上，`Transform` 相对那根骨头 |
| `InstanceParams` | 逐实例的四个材质参数，着色器里是 `input.instanceParams`：过热、瞳孔开合、呼吸光。每个数的含义由材质模型定，系统可以逐帧改 |
| `YieldsView` | 挡镜头时整件淡掉：`"to": "hunter"`（默认）给扛着的大件，镜头被墙顶到人跟前时淡；`"to": "lens"` 给挂着的灯，镜头贴近它时淡 |
| `Emitter` | 喷特效：`effect` 是 `content/effects/` 下的路径，`active` 开关，`rate` 发射倍数 |
| `Shelter` | 能躲雨的盒子范围，给玩法判断用，查 `isSheltered(world, position)`；画面上的遮雨由 water-rain 的深度图决定 |
| `Walkable` | 能站的盒子，斜放就是坡道，查 `findGround(world, position)` 得到高度、法线和踩着的实体；默认能跨上 0.65 米 |
| `Solid` | 走不进去的盒子：柱子、墙、木桶，查 `isSolid(world, position)`。立着的大件漏了会被 `tests/sceneSolids.test.ts` 报出来 |
| `Slot` | 怪物能待的位置：钉眼、管口、挂灯的梁；一处，或绕实体 +Y 的一圈（第一处在 +X，往 +Z 数，`skip` 跳过用不了的） |

### 出错时

任何一帧抛错、显卡停止响应，画面都会盖住，说明原因，给一个「重新打开」。所以该有的东西没有就直接抛错，写清是哪个文件的什么问题，不要吞掉，也不要自己弹提示。后台加载用 `loadOnce`：失败的不留在缓存里，下次要时重新加载。

### 改姿势

`Animator` 可以不写。每帧 animation 阶段先把 `ModelInstance.pose` 恢复成静止姿势，有 `Animator` 的再叠动画；`procedural` 阶段的系统接着改 `pose.translation / rotation / scale`（按节点下标，局部空间），改完引擎算矩阵。节点名在 `asset.nodes`，静止姿势在 `restPose`。整套姿势都自己算的怪物就不挂 `Animator`。

运行中造实体用 `context.spawn(config, parent)`，写法和场景配置一样；销毁用 `context.despawn(entity)`，子实体一起走。

### 天气

`Weather` 是唯一的时钟：雨强、湿润、蒸汽、雾、风、主光、天空、曝光都从它读，WGSL 里对应 `frame.rain` 等。雨的预警、开始、结束由关键帧决定，玩法系统读 `weather.state.rain`，不要自己计时。要加字段，改 `weather.ts` 和 `frame.wgsl` 各一处，并在提交里说明。

天空是一层按体积算的低云，代码在 `render/sky/`。随时刻变的写在关键帧里：`cloudCover` 盖多满、`cloudBase` 多低、`cloudGap` 漏光的云缝开多大、`skyZenith` 云上天光的颜色、`skyHorizon` 远处雾的颜色。不变的写在 `clouds`：云缝的方向和大小、云团大小、飘的速度、各种光的倍数。云一轮 256 帧画完，按它显示出来那一刻的天气画，不会滞后；切机位会立刻重画，只跳时刻则要八秒左右才完全跟上。

`clouds.brightness.lighting` 只影响天空照亮场景的强度，不影响看见的天空。天空盖几成雾由 `effects/atmosphere/` 的 `skyFog` 定。

### 高低

有没有水、水面多高、地面最低多低，写在场景 JSON 的 `levels` 里：`{ "water": 0, "lowestGround": -0.6 }`，没有水的场景不写 `water`。引擎每帧把暴雨涨的（天气的 `waterLevel`）算进去：

| 要知道 | 系统里 | 渲染模块里 | 着色器里 |
| :-- | :-- | :-- | :-- |
| 有没有水 | `context.levels.hasWater` | `frame.levels.hasWater` | |
| 现在的水面，米 | `context.levels.water` | `frame.levels.water` | `frame.waterLevel` |
| 最低的地面，米 | `context.levels.lowestGround` | `frame.levels.lowestGround` | `frame.lowestGround` |

没有水时水面取一个极低的值，所以「高出水面多少」「在不在水下」照常算就对，不用另写一支。要找雾从哪里起、东西掉到哪里为止这类底，用 `max(水面, 最低的地面)`。**不要拿高度和 0 比**，也不要直接读天气的 `waterLevel`。踩没踩水、水多深问 `waterDepthAt(levels, y)`。

## 9. 材质

材质模型是一段 WGSL，写三样东西，引擎把它套进写 GBuffer、前向、阴影三种 pass：

```wgsl
#include "engine/shaders/surface.wgsl"

struct MaterialParams { baseColor: vec3f, roughness: f32 }
@group(2) @binding(0) var<uniform> material: MaterialParams;
@group(2) @binding(1) var baseColorMap: texture_2d<f32>;

fn evaluateSurface(input: SurfaceInput) -> Surface {
  var surface = defaultSurface(input);
  surface.albedo = material.baseColor * textureSample(baseColorMap, anisotropicRepeat, input.uv).rgb;
  surface.roughness = material.roughness;
  return surface;
}
```

登记：`materialModels.register('painted_iron', { shader, params, textures: { baseColorMap: { fallback: 'white', srgb: true } } })`。之后任何 JSON 都能用它：`{ "model": "painted_iron", "params": { "roughness": 0.6 } }`。

每个材质配置都可以写 `average`（平均底色、自发光），光追命中时用它，不跑完整材质。

程序化凹凸用 `noise.wgsl` 的 `fbmWithSlope` 直接得到高度的导数，交给 `applyHeightGradient` 或 `applyHeightGradientUv`。对高度取 `dpdx` 会让斜纹碎成点阵。

`SurfaceInput` 里除了世界空间的位置和法线，还有 `localPosition` `localNormal`（静止姿势，骨骼动了也不变）、`localUp`（正上方在物体空间的方向）、`color`（没烘顶点色时全白）、`atlasUv`、`seed`、`isMoving`、`instanceParams`，见 `surface.wgsl`。

半透明写 `"alphaMode": "blend"`。贴图写 `public/assets/` 下带扩展名的路径，如 `"materials/cast_iron.png"`；没写的用模型登记的 `fallback`。

表面算完后统一经过 `applyWeather` 钩子变湿，材质作者不用管雨。

### 顶点自己会动

草、布条这类随风动的材质，登记时写 `displaces: true`，WGSL 里多给一个函数，返回顶点在世界空间挪多少米：

```wgsl
#include "engine/shaders/wind.wgsl"

fn displace(input: DisplaceInput) -> vec3f {
  // 顶点色 b 是弯曲量，根部 0、尖上 1；a 是每片叶子的随机数
  return windSway(input, input.color.b, input.color.a, material.swayReach, material.swayPeriod);
}
```

- 主画面、阴影、反射都会调它，上一帧的位置也用它再算一遍，所以影子和运动矢量跟着动，TAA 不拖影。
- 时间只能用 `input.time`，不能用 `frame.time`，否则上一帧的位置就错了。
- `windSway` 读引擎的风向和风力，风大弯得多，挨着的东西先后弯。别的动法自己写。
- 剔除用的包围球不含位移，挪几十厘米以上的要把模型的包围球做大。
- 不登记 `displaces` 的材质，着色器和管线都不变。

### 烘焙贴图

模型只烘形体带来的信息，颜色、锈、磨亮由材质现算。

| 数据 | 放在 GLB 哪里 | 着色器里 |
| :-- | :-- | :-- |
| 图集 UV（不重叠，0–1） | `TEXCOORD_1` | `input.atlasUv` |
| 大形起伏的切线空间法线 | `normalTexture`，`texCoord: 1` | `bakedNormalMap` |
| 四个遮罩，含义同顶点色 | `occlusionTexture`，`texCoord: 1` | `bakedMaskMap` |

- 材质槽直接叫材质库的名字：`materials/iron_cast`。同一种材质用几套图集时后面加 `#图集名`，如 `materials/iron_cast#shell`。场景里的 `materials` 映射优先于它，换了材质烘焙照样生效。
- 材质模型登记 `bakedNormalMap`、`bakedMaskMap` 两个贴图槽，就表示支持；模型带了图时引擎打开 define `BAKED`，把图填进去。
- 两张图都存线性 PNG，要么都给，要么都不给。

## 10. 六个插口

每个插件目录里有 README，写着接口、示例和先做什么。`setup(context)` 里登记，之后引擎来调。

分支 `example/plugin-slots` 上六个插口各有一个能跑的最小实现（遮蔽、水面、挡雨、雾、怪物系统、程序化模型），拿来看怎么接，效果不作数：`git diff origin/main...origin/example/plugin-slots -- src`。

| 插件 | 目录 | 通过什么接入 | 交出什么 |
| :-- | :-- | :-- | :-- |
| 全局光照与反射 | `src/plugins/lighting-gi/` | `addFeature`，阶段 `indirect` | `ambientOcclusion`、`diffuseIndirect`、`specularIndirect`、`irradiance*` |
| 水面与雨 | `src/plugins/water-rain/` | `addFeature`，阶段 `simulate` `shadows` `surface` `water` `transparent`；钩子 `SURFACE_WEATHER` | `rainShelter`，改写 `frame.targets.hdr` |
| 材质库 | `src/plugins/materials/`、`content/materials/` | `materialModels.register` | 材质模型、材质配置 |
| 动画与怪物行为 | `src/plugins/creatures/`、`content/creatures/` | `registerComponent`、`systems.add`，阶段 `fixed` `procedural` | 改写 `Transform` 和 `Animator` |
| 粒子与体积特效 | `src/plugins/vfx/`、`content/effects/` | `registerComponent`、`addFeature`，阶段 `simulate` `volumetrics` `transparent` | `fogVolume`，改写 `frame.targets.hdr` |
| 场景搭建与资产 | `src/plugins/world/`、`content/scenes|prefabs|cameras/`、`tools/assets/` | `modelGenerators.register`、JSON | 场景、预制体、模型 |

**交界处怎么定**

- 雨丝、水花、檐口滴水归 water-rain；蒸汽、烟、火星、墨归 vfx。
- 怪物身上的特效：creatures 在骨头上挂一个带 `Attachment` 和 `Emitter` 的子实体，只管开关，长什么样由 vfx 的 `content/effects/` 定。
- 湿润怎么改变表面归 water-rain，干的时候长什么样归 materials。
- 怪物的模型和骨骼归 creatures，材质用 materials 的。
- 引擎接口不够用：先在自己插件里绕过，同时告诉引擎的人要什么；不要直接改 `src/engine/`。确实是引擎的错，单独开分支修。

## 11. 资产

- 模型用 GLB，可用 meshopt 压缩，放 `public/assets/<类别>/`，**一律走 Git LFS**（`.gitattributes` 已配）。
- **贴图压成 KTX2**，显存是 PNG 的四分之一，读得也快：`pnpm textures --kind color hull.png`（底色、自发光 → BC7 sRGB；`data` 粗糙度等 → BC7；`normal` → BC5），GLB 直接 `pnpm textures crab.glb`，内嵌贴图原地换掉。种类压错了加载时会报错。
  每级 mip 再套一层 zlib（KTX2 标准自带的方案），浏览器原生解压，内容不变、文件小一半以上，显存不变。
  四个通道互不相关的平铺遮罩压了会糊，1024 以内的留 PNG。压缩过的只提交 KTX2，原图不进仓库。
- **贴图总量有预算**：high 档 1024 MB，`pnpm check` 超了就失败；调试面板和 `pnpm measure` 看现在用了多少、最大的是哪几张。大致分法：建筑和道具 500，怪物 350（一只 40），共用材质 100，特效 50。
- 模型导入引擎后的整包（网格、动作、贴图合计）不超过 20 MB，Boss 不超过 48 MB；单张贴图不超过 2048。
- 能用参数生成的就写生成器，不存网格。
- 只提交有权使用的资产，来源写进同目录的 `SOURCES.md`。
- **没定稿的模型不进仓库**：LFS 历史删不掉，每推一次都占一份。先放 `public/assets/models/_local/`，配 `_` 开头的场景和机位（`content/scenes/_crab.json`）看效果，这些都不会被 git 收进去。
- 效果图不进仓库，用环境变量 `CHIEFGAME_CONCEPT_DIR` 指过去。

### 建模脚本

模型由 Sculta 脚本加 Python 装配生成，都在 `tools/modeling/`，怎么装、怎么加一件看 [PIPELINE.md](../tools/modeling/docs/PIPELINE.md)。Sculta 本身是 GPL-3.0，自己下载，不进仓库；`pnpm check` 不查这个目录。

### 导入模型

`pnpm import-model <GLB 或所在目录>`，不管模型是用什么软件做的。各级合成一个 GLB，贴图压成 KTX2，网格用 meshopt 压缩（位置对齐到 0.06 毫米、米制 UV 0.12 毫米，肉眼看不出），默认写到 `models/_local/`；定稿加 `--final` 写到 `models/`。

| 文件 | 要不要 | 说明 |
| :-- | :-- | :-- |
| `<名>.glb` | 必须 | 最细一级，带骨架和动画 |
| `<名>.lod1.glb` … | 可选 | 更粗的几级，网格节点和最细一级同名。没有就自动减面 |
| `<名>.lods.json` | 自己出低级别时必须 | `{ "errors": [0.004, 0.012, 0.03] }`，各级和最细一级最多差几米。也可以用 `--errors` |
| `<名>_<图集>_normal.png`、`_mask.png` | GLB 里没嵌时 | 图集名就是材质名 `#` 后面那段；只有一套时写 `<名>_normal.png` |
| `<名>.rig.json` | 可选 | 骨架说明，原样抄过去 |

对 GLB 的要求：1 单位是 1 米，+Y 向上，+Z 是正前；材质名和贴图见「烘焙贴图」；`TEXCOORD_0` 也是 1 单位 1 米；动画用线性采样；网格节点不重名。

### 模型分级

- 换级看的是**画面上差几个像素**，不是距离：这一级的偏差投到画面上不到 `lodPixelError` 像素就用它。`lodPixelError` 按画质档定，high 档 1，见 `quality.ts`。所以不用给每件模型调切换距离，偏差写准就行。
- 每个带网格的节点各选各的，大建筑近处一件用细的、远处的用粗的。阴影和主画面用同一级。
- 光追和碰撞始终用最细一级（光追自己会再简化）。
- 文件里的写法：低级别是同名节点的子节点，`extras.lod` 写 `{ level, error }`。没有网格表示到这一级就不画。`import-model` 会写好，不用手写。
- 几个节点用同一个网格时只上传一份，还会合成一次绘制。重复的件请共用网格。

## 12. 检查和截图

| 命令 | 做什么 |
| :-- | :-- |
| `pnpm dev` | 开发，改代码、配置、WGSL 即时生效 |
| `pnpm check` | 完整检查：类型、lint、格式、单元测试、显卡检查，并行跑；中途改了文件算失败 |
| `pnpm land <提交>` | 排队合进 main：合并、检查、推，见下面「合进 main」 |
| `pnpm check --merged <提交>` | 那个提交做过完整检查、之后只合了 main 时用：不重跑显卡，规矩见下面「合进 main」 |
| `pnpm check:gpu` | 用真显卡编译全部着色器变体，渲染测试场景和正式场景，打印适配器名；是软件渲染就失败。没变的那几项直接认，`--fresh` 全部重跑 |
| `pnpm shaders [路径里的字]` | 编译全部 WGSL 或路径匹配的几个，三秒内出结果，不占显卡 |
| `pnpm shot --scene scald_blockout --shot 01_dry --software` | 在处理器上渲染一张 640×360 小图，十几秒，不占显卡、不用排队；加 `--texture gNormal --scale 1` 看中间贴图 |
| `pnpm shot --scene scald_blockout --shot 01_dry --weather 18 --quality capture` | 截图到 `output/`。省略 `--shot` 截全部机位，省略 `--weather` 用机位自己的时刻；另有 `--seed`、`--size` |
| `pnpm measure --scene scald_blockout --shot 01_dry` | 整帧、各模块、逐 pass 的显卡毫秒数，和占显存最多的贴图。省略 `--shot` 量全部机位；量 `--rounds` 轮取中位数，显卡降频或被别的程序占着的那轮重量；`--only gi.` 只看某个模块 |
| `pnpm measure:cpu` | 主线程每帧忙多久、归谁、在做什么，五个机位各一张表；`--built` 量 `pnpm build` 的成品，只有总数 |
| `pnpm import-model ../chief-assets/out/kettle_crab` | 导入模型，见第 11 节 |
| `pnpm textures --kind color a.png` · `pnpm textures b.glb` | 把贴图压成 KTX2，见第 11 节 |
| `pnpm compare --scene scald_blockout --shot 01_dry` | 和效果图比：并排、轮廓叠加、色差热图，再按取样点逐点报色差 |
| `pnpm compare --image a.png --concept b.png` | 任意两张图比 |
| `pnpm review` | 正式场景五个机位截完比完，出一张总表，说清比上次好了还是坏了；用法见 `src/plugins/world/README.md` |
| `pnpm stalls` | 开场多久、卡顿多长、进场以后还现编了哪些管线，见第 5 节「管线提前编好」 |
| `pnpm check:ui` | 像人一样打开网页用一遍：载入、换机位、停天气、下地走；`--built` 跑成品。截图在 `output/ui/` |
| `pnpm import-layout` | 灰模脚本 → 机位、场景、GLB |

平时调效果用 `--quality high`，一张不到两秒；`capture` 档累积 128 帧，出最终图用。`review`、`compare` 和 `import-layout` 要先设 `CHIEFGAME_CONCEPT_DIR`。

改着色器先跑 `pnpm shaders` 和 `--software`，确认没错再排队用真显卡。要单独跑某个 pass 试参数，拿 `tools/software/` 里的 `createSoftwareGpu`、`createSoftwareEngine`、`readTexture` 写几行临时脚本就行，放 `output/` 下不提交。软件适配器只在 Windows 上有，它的毫秒数没有参考价值。

软件渲染一个要占好几个核、4–10 GB 内存，**全机最多同时 2 个**，`pnpm check` 里的排最前，处理器也让别的程序先用。`createSoftwareEngine` 会自己排队，自己写的脚本用它就行；只编译着色器的不算。

`pnpm check` 里的单元测试也排队，全机最多两个会话同时跑：一起跑谁都快不了，还会超时。

这台机器大家共用，**同一时间只允许一个跑 WebGPU 的浏览器**。工具会自己排队（系统临时目录里的锁和队伍），不要绕过它自己起浏览器。排队的规矩：

- 分五档：`'check'` 是显卡检查和试玩，最前；`'measure'` 是量帧率和耗时；`'review'` 是不带 `--shot`、`--models` 的 `pnpm review`，大家照它调颜色；`'shot'` 是别的截图，不填就是它；`'recording'` 是录像，最后。同一档先到先得。后一档等满一小时，新来的上一档就不再插到它前面。
- 不用挂着命令等：`pnpm gpu:submit tools/shot.ts --scene …` 登记完就走，轮到了自己跑，打印的内容写进 `output/queue/`，最后一行是「结束，退出码 0」就是做完了。
- 同一个目录里又排了一次同样的命令，旧的自动撤下。`pnpm gpu:queue` 看有谁在排，`--first`、`--withdraw` 调顺序和撤下。
- 页面的源码轮到时才读：排队期间别动那个工作树，也不会拍到旧代码。
- 好几段的用 `withScenePageInTurns`，每做完一段，有该排前面的在等就先让出来。录像一次占显卡不超过 5 分钟，一段就超的把 `--seconds` 拆短。
- 排多久都不会超时；只有同一个进程占着 20 分钟不放才报错。每次用完会打印等了多久、占了多久。
- 显卡检查分「着色器」「试验台」「沸雨檐城」三项，各记下自己真正用到的东西：全部 TS、场景读过的配置、编译过的 WGSL、下载过的模型和贴图。一个都没变，就认本机任何一个工作树 24 小时内的通过结果，不占显卡。只改怪物配置不会重拍场景，改了 TS 一定全部重跑。
- 类型、规范、格式、单元测试也一样：提交好的内容 24 小时内在本机查过，就不再重跑。
- 不用显卡的事（压视频、拼图、比色差）放到让出显卡以后做。

### 合进 main

每个分支、每一版 main 都有一次完整的显卡检查，但不重复跑：

1. 在自己分支上提交好，跑一次 `pnpm check`，记下过了的提交号。
2. `pnpm land <那个提交号>`。合并也排队，一次只有一个会话在合，不会检查完发现 main 又动了。轮到以后它合进最新的 `origin/main`，跑 `pnpm check --merged <那个提交号>`，过了就推。不要绕过它直接推 main。
3. `--merged` 只跑不占显卡的：类型、规范、格式、单元测试、全部着色器、两个场景各一张软件小图。合完又改过、改了公共代码（`src/engine/`、`src/app/`、依赖）、动了不止一个模块、或 main 上也改了同一个代码文件时，它会说明原因，自己改跑完整的。
4. 有冲突时 `land` 会停下、退回合并前。自己合好、解掉冲突、提交，从第 1 步再来。

main 最新提交的完整检查由引擎会话一个人负责，用 `node tools/checkMain.ts`：有新提交就排一次，攒着的合成一次跑。加 `--once` 只查到最新为止。最近一次通过的提交是本机的 `refs/checked/main`，`git log refs/checked/main..origin/main` 看还没查到的。没过的话，它会通知引进问题的会话马上修，修好之前别的功能先不往上叠。

## 13. 代码规范

- 严格模式；导入写全 `.ts` 扩展名；不用 `enum`、参数属性（Node 要能直接跑工具脚本）。
- 一个文件一件事，350 行以内；函数 80 行以内。超了说明该拆。
- 名字用英文全称，注释和文档用中文。注释写为什么、写约定，不复述代码。
- 不留死代码、不留注释掉的代码、不留「以后可能用」的参数。
- 没有跨文件的魔法数字：能调的进 `content/` 或 `quality.ts`。
- 错误要当场抛出并说清是谁、缺什么，不要悄悄用默认值。
- 着色器和 TypeScript 一样审：不复制粘贴，共用的进 `engine/shaders/`。

### Git

- `main` 只放能跑的版本，合并前 `pnpm check` 必须全过。
- 开发走分支 `feat/<插件>-<内容>`，修错 `fix/<内容>`。并行的会话各用一个 worktree，不要共用工作目录。
- 提交信息用中文说清做了什么，前缀写模块：`water-rain: 水面折射`。
- 不提交密钥、本机路径、个人信息、构建产物。

## 开工步骤

```bash
git worktree add ../chiefgameHD-water -b feat/water-surface origin/main
cd ../chiefgameHD-water
pnpm install
pnpm check
pnpm dev
```

1. 读本文第 1、5、8、10 节，再读自己插件目录的 README。
2. 只动自己的目录和自己那部分 `content/`。
3. 用 `pnpm shot` 截图对着效果图看，用调试面板盯耗时。
4. 合并前把自己当审查的人读一遍改动。
