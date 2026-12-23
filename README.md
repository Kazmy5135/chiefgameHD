# 沸雨檐城

浏览器里实时渲染的 3D 场景：半淹在沸腾泥沼上的赤铜锅炉聚落，黑雨、屋檐、怪物。WebGPU + 手写 WGSL。

- 架构、接口、规范：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- 需要桌面版 Chrome 或 Edge，和一块独立显卡（目标 RTX 3060 Ti，1080p）

## 打开看

**拿到的是成品文件夹（`dist/`）**：Windows 上双击里面的 `start.cmd`，浏览器会自己打开，关掉那个黑窗口就停。不用装别的。
直接双击 `index.html` 打不开，浏览器不让网页从硬盘读模型。放到任意静态网站上也能用，要 `https`。

**从源码**：需要 Node 24、pnpm、Git LFS。

```bash
pnpm install
pnpm start    # 打包成 dist/ 并打开成品
pnpm dev      # 开发，改了立即生效
pnpm check    # 全部检查
```

## 操作

| 键 | 做什么 |
| :-- | :-- |
| `1`–`5` | 五个机位；同时把天气拨到那张效果图的时刻 |
| 拖动画面、`W A S D`、`Q E`、`Shift` | 从当前机位自由飞；升降；加速 |
| `F` / `G` | 自由飞 / 下地走。走路时鼠标锁住，`Esc` 放开，点画面再锁 |
| `空格` | 停住或继续天气；水、汽、怪物照样动 |
| `H` | 藏起界面，截图用 |
| 「看怪物」 | 进展台：挑一只怪、挑一个动作；拖动画面绕着看，滚轮拉近，`1`–`6` 换怪 |
| `` ` `` | 开发用的调试面板 |

网址参数：`?quality=low|medium|high`、`?shot=04_bridge`、`?weather=76`（一轮天气的第几秒）、`?scene=test_bench`、`?models=<套装名>`（临时换一套模型看）、`?scene=creature_stage&creature=old_boiler`（直接看某一只怪）。
