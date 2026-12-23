"""四根柱子一面斜顶的铁皮棚，尺寸照灰模的 hut()：坡下在 +Z。零件见 lib_hut.sculta。下划线开头，build.py 不把它当资产。

形体脚本里要有：tin_a tin_b tin_c tin_nail post stick_<长度×10> knee knee_bolt lamp_rod；柱子站在台面上的还要 shoe；有台面的要 floor_a floor_b floor_nail_a floor_nail_b；
木板顶的把 tin_ 换成 board_a board_b board_c board_nail。
"""
import numpy as np

from pipeline.assemble import Place
from pipeline.xf import R, S, T, bone_frame

SHEET, COVER = 3.0, 0.72                             # 铁皮一张长、盖住多宽
BEAM, KNEE, POST, ROD = 0.085, 0.80, 3.0, 0.45        # 梁半高；斜撑、柱子、灯钩的料长


class Hut:
    def __init__(self, places, name, w, d, floor, roof, sticks, seed, pitch=0.12, atlas="wood", tin="tin"):
        """roof 是铁皮正中的高度；sticks 是备好的梁长，pitch 是坡度（弧度）。件的名字：<name>_frame、_post_0..3、_roof_0..。"""
        self.pl, self.name, self.w, self.d, self.floor, self.roof, self.sticks, self.atlas, self.tin = places, name, w, d, floor, roof, sticks, atlas, tin
        self.pitch = pitch; self.rng = np.random.default_rng(seed); self.pieces = []; self.X, self.Z = w / 2 - 0.2, d / 2 - 0.2

    def put(self, piece, part, M, **k):
        piece = f"{self.name}_{piece}" if self.name else piece; self.pieces += [piece] * (piece not in self.pieces)
        self.pl.append(Place(part, M, piece, **({"group": self.name or "hut", "atlas": self.atlas} | k)))

    def under(self, z, drop=0.0):
        """z 处铁皮底下 drop 的高度。"""
        return self.roof - 0.03 - np.tan(self.pitch) * z - drop

    def stick(self, a, b, piece="frame", **k):
        """从 a 到 b 一根梁，挑最接近的料。"""
        a, b = np.array(a, float), np.array(b, float); n = np.linalg.norm(b - a); one = min(self.sticks, key=lambda q: abs(np.log(n / q)))
        up = (0, 0, 1) if abs((b - a)[2]) < 0.5 * n else (1, 0, 0); self.put(piece, f"stick_{round(one * 10)}", bone_frame(a, b, up) @ S(1, n / one, 1), **k)

    def knee(self, a, way, q, face):
        """柱子上 a 点往 way 斜撑到梁底，升 q 走 q；朝外（face）那面两头各一颗螺栓。
        单独一个遮蔽组：柱子四根共用一份贴图，斜撑的影子会印到别的面上。"""
        a, way = np.array(a, float), np.array(way, float); b = a + q * (way + (0, 1, 0)); u = (b - a) / np.linalg.norm(b - a); side = face * np.array((abs(way[2]), 0, abs(way[0])))
        self.put("frame", "knee", bone_frame(a - 0.03 * u, b, (abs(way[2]), 0, abs(way[0]))) @ S(1, (np.linalg.norm(b - a) + 0.06) / KNEE, 1), group="knee", lod_max=2)
        for p in (b - 0.12 * u, a + 0.25 * u):                      # 埋不进柱子，也不顶着梁
            self.put("frame", "knee_bolt", T(*(p + 0.052 * side)) @ (R("x", 90 * face) if way[0] else R("z", -90 * face)), group="knee", tex=1.5, lod_max=0)

    def frame(self, foot=None, shoe=True, post="post", lean=False):
        """柱、梁、斜撑。foot 是柱脚的高度，不填就站在台面上。lean：后面靠墙，没有后柱，前柱冒出棚顶一截。"""
        X, Z, foot = self.X, self.Z, self.floor if foot is None else foot; q = 0.45
        for i, (x, z) in enumerate(((-X, -Z), (-X, Z), (X, -Z), (X, Z))):
            if lean and z < 0:
                continue
            top = self.under(z, 2 * BEAM); self.put(f"post_{i}", post, T(x, foot, z) @ R("y", 0 if lean else 90 * i) @ S(1, (top - foot + 0.40 * lean) / POST, 1))
            if shoe:
                self.put(f"post_{i}", "shoe", T(x, self.floor, z), atlas=self.atlas, lod_max=2)
            self.knee((x, top - q, z), (-np.sign(x), 0, 0), q, np.sign(z))
            if lean:                                               # 靠墙的棚只有前柱，往墙那边也撑一根
                self.knee((x, top - q, z), (0, 0, -1), q, np.sign(x))
        for z in (-Z, 0, Z):
            y = self.under(z, BEAM); self.stick((-self.w / 2 - 0.25, y, z), (self.w / 2 + 0.25, y, z))
        for x in (-X, X):
            self.stick((x, self.under(-Z, BEAM * 2.4), -Z), (x, self.under(Z, BEAM * 2.4), Z))

    def cover(self, rows=1, lap=0.25):
        """铺铁皮，一列一件，引擎可以一片片掀。rows=2 时上张压下张，搭 lap 米。"""
        W, D = self.w + 0.8, self.d + 0.9; n = round(W / COVER); kinds = "abc"; last = -1; length = (D + lap * (rows - 1)) / rows
        for i in range(n):
            x = (i + 0.5) / n * W - W / 2
            for r in range(rows):
                k = self.rng.choice([q for q in range(3) if q != last]); last = k; z = (r - (rows - 1) / 2) * (length - lap)
                M = T(x, self.roof + (i % 2) * 0.020 + (rows - 1 - r) * 0.030, 0) @ R("x", np.degrees(self.pitch)) @ T(0, 0, z) @ R("y", self.rng.uniform(-0.5, 0.5))
                self.put(f"roof_{i}", f"tin_{'abc'[k]}", M @ S(W / n / COVER, 1, length / SHEET), group="tin", atlas=self.tin)
                for q in (-0.42, 0.42):
                    self.put(f"roof_{i}", "tin_nail", M @ T(0, 0, q * length), group="tin", atlas=self.tin, lod_max=0)

    def boards(self, pieces, per=2, width=0.40):
        """铺木板顶：分成 pieces 件，每件 per 条板，一高一低错开。"""
        W, D = self.w + 0.8, self.d + 0.9; n = pieces * per; last = -1
        for i in range(n):
            k = self.rng.choice([q for q in range(3) if q != last]); last = k; piece = f"roof_{i // per}"
            M = T((i + 0.5) / n * W - W / 2, self.roof + 0.022 + (i % 2) * 0.030, 0) @ R("x", np.degrees(self.pitch)) @ T(0, 0, self.rng.uniform(-0.07, 0.07)) @ R("y", 180 * (i // 3 % 2) + self.rng.uniform(-0.7, 0.7))
            self.put(piece, f"board_{'abc'[k]}", M @ S(W / n * 1.08 / width, 1, D / 3.9), group="tin")
            for z in (-self.Z, 0, self.Z):
                self.put(piece, "board_nail", M @ T(0, 0, z), group="tin", lod_max=0)

    def lamp(self, y):
        """中梁底下挂一根灯钩，灯挂点在高度 y。返回挂点。"""
        top = self.under(0, 2 * BEAM); self.put("frame", "lamp_rod", T(0, top, 0) @ S(1, (top - y) / ROD, 1), lod_max=2); return T(0, y, 0)

    def deck(self, half, band=True):
        """木台面：四块拼成，half 是一块的 (长, 宽)；四周托梁，四角矮木桩，band 是箍铁箍。"""
        y = self.floor; a, b = half
        for i, (x, z) in enumerate(((-1, -1), (1, -1), (-1, 1), (1, 1))):
            F = T(x * a / 2, y, z * b / 2) @ R("y", 180 * (i % 2)); self.put(f"floor_{i}", f"floor_{'abba'[i]}", F); self.put(f"floor_{i}", f"floor_nail_{'abba'[i]}", F, tex=1.2, lod_max=0)
            M = T(x * (a + 0.02), 0, z * (b + 0.02)) @ R("y", 90 * i); self.put("base", "pile", M)
            if band:
                self.put("base", "pile_band", M @ T(0, 0.06, 0), lod_max=2)
        for z in (-b + 0.12, 0, b - 0.12):
            self.put("base", "edge", T(-a - 0.05, y - 0.19, z) @ R("z", -90), lod_max=9 if z else 1)
        for x in (-a + 0.12, a - 0.12):
            self.put("base", "side", T(x, y - 0.185, -b + 0.05) @ R("x", 90), lod_max=2)


BAKE = dict(cage=0.02, micro=0.03, lods=(0.45, 0.2, 0.1), lod_err=(0.006, 0.018, 0.045))


def spread(at, *huts):
    """layout：每座棚的件都放到它的世界位置。at 和 huts 一一对应。"""
    return {p: [M] for M, h in zip(at, huts) for p in h.pieces}
