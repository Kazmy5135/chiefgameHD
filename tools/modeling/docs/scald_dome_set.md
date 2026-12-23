# 大穹顶、栈道、灯和道具：交付清单

脚本在 `src/sculta/<名>/`、`src/assets/<名>.py`，成品在 `out/<名>/<名>.glb`（同目录 `.lod1–3.glb`、`_normal.png`、`_mask.png`、`.rig.json`）。
原点、朝向和灰模同名件一致，换 Model 时 Transform 不用动；材质名就是材质库的配置名。重做一件：`tools/venv/Scripts/python build.py <名>`。

| 资产 | 替换灰模 | 三角 LOD0 / 1 / 2 / 3 | 贴图 | 对照图 `review/` |
| :-- | :-- | :-- | :-- | :-- |
| scald_dome | dome（不含木台） | 110812 / 80356 / 34514 / 22922 | 2 套 2048 | scald_dome_vs_ref.jpg |
| round_deck | dome 的木台，同一个原点叠放 | 56800 / 40602 / 27812 / 22768 | 1 套 2048 | round_deck_vs_ref.jpg |
| boardwalk | walkway_0 到 walkway_6 七条合成一件，放世界原点、不转 | 178624 / 105964 / 78498 / 48230 | 1 套 2048 | boardwalk_vs_ref.jpg |
| lamp_post | lamp_post | 1632 / 1516 / 992 / 680 | 1 套 1024 | lamp_post_vs_ref.jpg |
| oil_lamp | lamp_amber | 3856 / 3440 / 2238 / 994 | 1 套 1024 | 见 scald_dome、cauldron_lid |
| oil_lamp_red | lamp_red | 3856 / 3440 / 2238 / 994 | 1 套 1024 | 见 lamp_post |
| steam_valve | valve | 9976 / 7882 / 2966 / 1766 | 1 套 1024 | steam_valve_vs_ref.jpg |
| cauldron_lid | lid | 15870 / 12946 / 9988 / 5934 | 2 套 2048 | cauldron_lid_vs_ref.jpg |
| tin_shed | shed（不含灯、桶、钩） | 38906 / 24116 / 18564 / 13502 | 2 套 2048 | tin_shed_vs_ref.jpg |
| barrel | shed 里的木桶 | 5794 / 4746 / 3820 / 2476 | 1 套 1024 | scald_set_vs_06.jpg |
| meat_hook | shed 里的吊钩 | 1360 / 1338 / 1026 / 606 | 1 套 512 | scald_set_vs_06.jpg |

整套并排图：`review/scald_set_01_vs_ref.jpg`、`scald_set_02_vs_ref.jpg`（同机位，左效果图、中模型、右描边）、`scald_set_vs_06.jpg`（和拆件图逐件比）。由 `src/assets/_scald_scene.py` 的 `full_sheet`、`beside_sheet` 生成。

遮罩贴图是法线的一半大小。

磨损（木纹、开裂、锤痕、砂眼、磕碰）统一由 `src/assets/_wear.py` 雕进高模再烘成法线：在资产里写 `prepare=worn({部件: (边长, wood(...) / hammered(...) / cast(...))})`。

## 相对棚子的位置（tin_shed 的子件）

- barrel：(-2.6, 0.5, 0.6) 转 20°；(-2.0, 0.5, -0.5) 转 140°；(2.7, 0.5, 0.4) 转 250°
- meat_hook：(-1.1, 3.62, 0.2) 转 -17°；(0, 3.62, 0.2) 转 8°；(1.1, 3.62, 0.2) 转 33°
- 全部资产的世界位置：`src/assets/_scald_scene.py` 的 `stage()`

## 给怪和特效留的位置（在 `.rig.json` 的 sockets、rivet_slots）

- scald_dome：lamp_1–6、hanger_1–8（半径 6.4、高 5.3）、port_1–2（过路管 P4、P5）、drip_1–16、fire、steam；空钉眼 rivet_slots 三圈：drum_low 25 处、drum_high 26 处、eave 40 处
- drum_low 少一处：方位 27.7° 那处落在炉门里，真铆钉也相应去掉一颗。场景里 `drum_rivets_low` 是 26 处均匀一圈，炉门那处别用
- tin_shed：port（P3）、hanger_1–2、hook_1–3、lamp_1–2；棚顶九列 roof_1–9 是独立节点，可以单独掀
- steam_valve：手轮是独立节点 wheel，绕自己的 Y 轴转；cauldron_lid：lamp、steam；lamp_post：lamp

## 和派活文字不一样的地方

- 压条 12 条（每 30° 一条），不是 8 条：效果图 01 和灰模都是 12 条
- 顶盖用旧铜，不是铁：照效果图 01
- 檐底加了一圈内圈梁（半径 6.32、高 5.62）：灰模里没有，角撑和檐灯要有地方固定

## 01 和 06 画得不一样的地方，照 01

- 总汽阀右腿：06 有一道法兰，01、02 没有，没加
- 铁釜：06 釜面有一道铆接带、把手高而方；01、02 釜面光滑、把手低平，没加

## 没做像、没验的

- 没在引擎里看过。对照图用的是管线预览器，颜色、铜绿、锈、玻璃发光都是近似值，水面和雾也没有；预览里铁箍偏橙红、木头偏灰、灯玻璃不亮，要以引擎材质库为准
- 铜绿流痕、积水反光没有做进模型，靠材质库
- tin_shed 在效果图里大半被灯杆挡住，能对上的只有左檐角和露出的那段棚顶
- 贴图密度：穹顶、木台约 1.1 像素/厘米，铁釜 0.6，贴脸看靠材质库的细节层
