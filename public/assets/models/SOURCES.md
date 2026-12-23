# 来源

模型、贴图、骨骼和参考动作由 [tools/modeling](../../../tools/modeling/docs/PIPELINE.md) 的脚本生成。只有 `rain_catcher` 的一只手和 `old_drum` 的两只手例外：形体是用 TripoSG 从项目设定图生成的白模，再加工成现在的样子，见 [tools/modeling/SOURCES.md](../../../tools/modeling/SOURCES.md) 的「用图片生成的手」。
每件的脚本是 `tools/modeling/src/assets/<文件名>.py`，形体源文件在 `tools/modeling/src/sculta/<文件名>/`；用到的软件和许可证见 [tools/modeling/SOURCES.md](../../../tools/modeling/SOURCES.md)。

重出一件：先在 `tools/modeling` 里 `python build.py <文件名>`，再回仓库根目录 `pnpm import-model tools/modeling/out/<文件名> --final`。
LFS 历史删不掉，没定稿的先导到 `_local/`（不加 `--final`）。

| 文件 | 是什么 |
| :-- | :-- |
| `stoker` | 怪：添煤的 |
| `rain_catcher` | 怪：接雨的 |
| `false_eaves` | 怪：借檐的 |
| `kettle_crab` | 怪：伞背沸蟹 |
| `false_rivet`、`hanging_lamp`、`passing_pipe` | 怪：假铆钉、挂檐灯、过路管 |
| `old_drum` | Boss：老汽包 |
| `eaves_king` | Boss：湿檐旧王 |
| `barto` | 主角巴尔托，身体、随身件和头合成一件，带骨架 |
| `barto_hammer`、`barto_hook`、`barto_chain` | 巴尔托的蒸汽铆钉锤、钢钩、一节铁链 |
| `king_arm_meat` | 割下来的旧王主触腕，扛在肩上，带骨架 |
| `meat_claw`、`meat_fat`、`meat_lamp`、`meat_pipe`、`meat_rivet` | 割下来的小件肉：蟹钳、油脂囊、灯囊、管节肉、铆钉肉 |
| `cold_box` | 背在身上的冷链箱 |
| `king_cable` | 拴旧王的一圈钢缆 |
| `rift_gate`、`meat_scale` | 裂隙闸门、挂肉的秤 |
| `scald_dome`、`round_deck` | 赤铜大穹顶和它底下的圆木台 |
| `cauldron_lid`、`crab_husk` | 倒扣铁釜棚、空蟹壳 |
| `boiler_belly` | 躺倒的大炉筒 |
| `standing_boiler`、`boiler_pipes_a`、`boiler_pipes_b`、`boiler_pipes_c` | 立式锅炉的炉身和三式管子 |
| `steam_main`、`steam_valve` | 架空粗汽管、总汽阀 |
| `stone_bridge`、`bridge_hut`、`gate_hut`、`tin_shed` | 石桥、桥边小棚、闸门棚、腌肉棚 |
| `boardwalk`、`lamp_post`、`oil_lamp`、`oil_lamp_red` | 栈道、灯杆、两种油灯 |
| `plaza_deck`、`plaza_huts`、`plaza_scrap` | 废锅炉广场：铁板台面、三间棚、破烂 |
| `fords`、`mud_bed`、`shore_reeds` | 浅水路、泥底、岸边水草 |
| `barrel`、`meat_hook` | 木桶、吊钩 |
| `test_crate`、`test_tentacle`、`blockout/` | 引擎测试件和灰模，由 `tools/` 里的脚本生成 |
