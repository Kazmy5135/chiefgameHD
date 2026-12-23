"""石砌高架桥，五个拱。原点在桥中线的水面上（世界 z = -62），+Z 朝镜头，尺寸照灰模 L.bridge。

石头只备了 STOCK 里那几种料，墙是在这里一块块砌出来的：每块给 x、y 的范围和露出来的面，挑最接近的料，略微放缩。
形体脚本 stones_a、stones_b、slabs、far、cuts 由 write_stones 写出来：备料一样一块，slabs 是桥面大石板；压在拱线上的先摆好位置，再用拱洞真切。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.sculta import SRC
from pipeline.xf import R, S, T

SPANS = [-40, -20, 0, 20, 40]
PIERS = [-50, -30, -10, 10, 30, 50]
AX, AY, SPRING = 8.0, 7.0, 5.0                       # 拱：半宽、矢高、圆心离水
WALL, PIER, DECK = 3.1, 3.5, 4.2                     # 拱墙、桥墩、桥檐的前脸离中线
IMPOST, TOP, DECK_TOP = 5.35, 13.4, 14.4             # 墩帽顶、墙顶、桥面

def rows(y0, y1, n, seed, vary=0.075):
    """y0 到 y1 砌 n 皮，每道横缝上下挪 vary 以内。"""
    q = np.linspace(y0, y1, n + 1); q[1:-1] += np.random.default_rng(seed).uniform(-vary, vary, n - 1); return q


ROWS = rows(IMPOST, TOP, 10, 4)                      # 墙的十皮
LAMP = (-10, 4.28, 4.38)                             # 灯挂在弯臂末端
SLAB = 12.25                                         # 墩顶两道石带从这儿起
GAP = 0.012                                          # 灰缝
KING = 1                                             # 湿檐旧王住第二个拱
VIEW = dict(at=(-10, 6, 0), dist=78, h=22, fov=36, r=36)
rng = np.random.default_rng(62)


# 备料：名字 -> (用在哪, 长, 厚, 高, 几种样子)。wall 墙面；quoin 压角，露三面；slab 墩顶石带；foot 墩脚大石；eave 桥檐；flag 桥面
STOCK = {"stub": ("wall", 0.52, 0.40, 0.73, 2), "short": ("wall", 0.80, 0.40, 0.73, 3), "mid": ("wall", 1.20, 0.40, 0.73, 4), "long": ("wall", 1.65, 0.45, 0.73, 3), "nub": ("quoin", 0.70, 0.75, 0.73, 2),
         "quoin": ("quoin", 1.35, 0.75, 0.73, 3), "slab": ("slab", 1.50, 0.80, 0.57, 3), "eave": ("eave", 1.75, 1.05, 1.02, 3), "flag": ("flag", 3.10, 0.30, 2.00, 4), "foot": ("foot", 1.80, 0.90, 1.02, 3)}
FAR = 2                                              # 从这一级起石头换成方块


# --- 砌墙 ---
def stone(x0, x1, y0, y1, face, depth=None, end=0, use="wall"):
    """一块石头：占 x0..x1、y0..y1，前脸在 z = face，往里厚 depth。end：哪一头露在外面（-1 左，1 右，0 都不露）。返回 (料名, 矩阵, 贴图份数号)。"""
    w, h = x1 - x0 - GAP, y1 - y0 - GAP; use = "quoin" if end and use == "wall" else use
    kind = min((k for k in STOCK if STOCK[k][0] == use), key=lambda k: abs(np.log(w / STOCK[k][1]))); _, a, b, c, n = STOCK[kind]
    d = depth or b; spin = 0 if end else 180 * rng.integers(2)      # 不压角的一半转 180 度用，看不出重复
    loose = 0.2 if use == "flag" else 1                              # 桥面要平，不能高高低低
    M = T((x0 + x1) / 2, (y0 + y1) / 2, face - d / 2 + loose * rng.uniform(-0.035, 0.025)) @ R("z", spin + loose * rng.uniform(-0.55, 0.55)) @ S(w / a, h / c, d / b)
    return f"{kind}_{rng.integers(n)}", M, end % 3


def no_back(M):
    """石头朝里的那面看不见，不要。"""
    front = M[:3, 2] / np.linalg.norm(M[:3, 2]); return lambda c, n: n @ front > -0.7


def course(x0, x1, length, half=False, wobble=0.25):
    """一皮墙的竖缝位置，两头固定；half 错开半块。"""
    n = max(1, round((x1 - x0) / length)); w = (x1 - x0) / n; inner = [x0 + w * (i + 0.5) for i in range(n)] if half else [x0 + w * i for i in range(1, n)]
    return [x0, *(v + w * rng.uniform(-wobble, wobble) for v in inner), x1]


def wall(x0, x1, ys, face, length=1.25, depth=None, ends=False, use="wall"):
    """平着砌一片墙，隔皮错缝。ends：两头露在外面。"""
    out = []
    for i, (y0, y1) in enumerate(zip(ys, ys[1:])):
        q = course(x0, x1, length, i % 2); last = len(q) - 2
        out += [stone(a, b, y0, y1, face, depth, ((k == last) - (k == 0)) if ends else 0, use) for k, (a, b) in enumerate(zip(q, q[1:]))]
    return out


def ring(hx, hz, ys, length, corner=0.75, use="wall", wobble=0.25):
    """绕一圈砌的方柱子，隔皮换哪一面的石头压角。hx、hz 是半宽，corner 是压角石的厚。"""
    out = []
    for i, (y0, y1) in enumerate(zip(ys, ys[1:])):
        for turn, half, face, long in ((0, hx, hz, i % 2), (180, hx, hz, i % 2), (90, hz, hx, 1 - i % 2), (270, hz, hx, 1 - i % 2)):
            q = course(-half, half, length, wobble=wobble) if long else course(corner - half, half - corner, length, wobble=wobble); last = len(q) - 2
            out += moved(R("y", turn), [stone(a, b, y0, y1, face, corner if long and k in (0, last) else 0.45, ((k == last) - (k == 0)) if long else 0, use) for k, (a, b) in enumerate(zip(q, q[1:]))])
    return out


moved = lambda X, stones: [(n, X @ M, v) for n, M, v in stones]


# --- 拱墙 ---
def spandrel():
    """右半边拱墙的石头，按和拱线的关系分两类：完整的，压线要切的（x0, x1, y0, y1）。左半边镜像。"""
    whole, crossing = [], []; W = AX / 6.5; inside = lambda x, y: (x / AX) ** 2 + (max(0, y - SPRING) / AY) ** 2 < 1
    g = np.random.default_rng(5)
    for r, (y0, y1) in enumerate(zip(ROWS, ROWS[1:])):
        xs = [0.0] + [(k + 0.5) * W if r % 2 == 0 else (k + 1) * W for k in range(7)]; xs = [x for x in xs if x < AX - 0.3] + [AX]
        xs = [xs[0], *(x + g.uniform(-0.17, 0.17) for x in xs[1:-1]), xs[-1]]
        for a, b in zip(xs, xs[1:]):
            if inside(b - 0.10, y1 - 0.10):                    # 切完只剩一丝的不要，那里有铜箍盖着
                continue
            (crossing if inside(a, y0) else whole).append((a, b, y0, y1))
    return whole, crossing


def write_stones(crossing):
    """写形体脚本：stones_a、stones_b 是备料，far 是远处用的方块，cuts 是压在拱线上切过的石头。分开是因为 Sculta 一次求值有步数上限。"""
    line = lambda name, seed, a, b, c, tail="", make="stone": f'{name} = {make}({seed}, {a / 2:.4f}, {b / 2:.4f}, {c / 2:.4f}){tail} | mat("pier_stone")'
    shape = lambda use, far="": ("flag" if use == "flag" else "far" if far else "stone") + ("_far" if use == "flag" and far else "")
    stock = [line(f"{k}_{i}", 100 * j + 10 * i + 1, a, b, c, make=shape(use)) for j, (k, (use, a, b, c, n)) in enumerate(STOCK.items()) for i in range(n)]; slabs = [q for q in stock if " = flag(" in q]; stock = [q for q in stock if q not in slabs]
    far = [line(f"{k}_far", 100 * j + 1, a, b, c, make=shape(use, "far")) for j, (k, (use, a, b, c, n)) in enumerate(STOCK.items())]
    void = "_void = extrude2d([(AX*1.001*cos(2*pi*i/96), ZS + AZ*1.001*sin(2*pi*i/96)) for i in range(96)], 2, 4) | rot(90, 0, 0)"
    cuts = [line(f"cut_{i}", 900 + 10 * i, b - a - GAP, 0.40, y1 - y0 - GAP, f" | move({(a + b) / 2:.4f}, {0.2 - WALL:.2f}, {(y0 + y1) / 2:.4f}) | cut(_void)") for i, (a, b, y0, y1) in enumerate(crossing)]
    for name, rows in (("stones_a", stock[:14]), ("stones_b", stock[14:]), ("slabs", slabs), ("far", far), ("cuts", [void, *cuts])):
        f = SRC / f"stone_bridge/{name}.sculta"; text = "\n".join(["# 由 src/assets/stone_bridge.py 的 write_stones 生成，别手改", *rows, ""])
        if not f.exists() or f.read_text(encoding="utf8") != text:
            f.write_text(text, encoding="utf8", newline="\n")


def barrel():
    """拱底：一条条顺着桥洞砌，隔条错缝。椭圆上按角度等分，每条的宽度按当地弧长算。"""
    out = []; t = np.linspace(np.arcsin((IMPOST - SPRING) / AY), np.pi - np.arcsin((IMPOST - SPRING) / AY), 32)
    for i, (t0, t1) in enumerate(zip(t, t[1:])):
        a, b = (np.array([AX * np.cos(q), SPRING + AY * np.sin(q)]) for q in (t0, t1)); c = (a + b) / 2; w = np.linalg.norm(b - a)
        frame = T(c[0], c[1], 0) @ R("z", np.degrees(np.arctan2(b[1] - a[1], b[0] - a[0]))) @ R("x", -90)     # 局部 z 朝下（桥洞里），局部 y 顺着桥洞
        q = course(-WALL + 0.12, WALL - 0.12, 1.24, i % 2)
        out += moved(frame @ R("z", 90), [stone(u, v, -w / 2, w / 2, 0.0, 0.34) for u, v in zip(q, q[1:])])
    return out


def make():
    pl = []

    def P(piece, names, M=np.eye(4), **k):
        k = dict(group="bld", atlas="stone") | k; pl.extend(Place(n, M, piece, **k) for n in names)

    def lay(piece, stones, M=np.eye(4), share=0):
        """share：遮蔽另起一份。柱子四角全露，墙上的压角石侧面被墙挡掉一半，不能共用。"""
        for n, X, v in stones:
            v += share * (v > 0)
            X = M @ X; kind = n.rsplit("_", 1)[0]; high = STOCK[kind][0] in ("eave", "flag")      # 桥檐和桥面在十几米高处
            P(piece, (n,), X, near_y=0.0, variant=v, lod_max=FAR - 1, keep=no_back(X), tex=0.6 if high else 1.0)
            P(piece, (kind + "_far",), X, group="far", near_y=0.0, variant=v, lod_min=FAR, tex=0.3)
    flip = R("y", 180); mirror = S(-1, 1, 1)
    # 一跨
    whole, crossing = spandrel(); write_stones(crossing)
    for side in (np.eye(4), flip):
        for m in (np.eye(4), mirror):
            for a, b, y0, y1 in whole:
                if a > 0 or m is not mirror:                # 正中的那块不镜像，横跨中线
                    lay("span", [stone(a if a > 0 else -b, b, y0, y1, WALL)], side @ m)
            P("span", [f"cut_{i}" for i in range(len(crossing))], side @ m, near_y=0.0, keep=no_back(side @ m))
            P("span", ("band_1", "band_2", "band_3", "band_4", "band_leg"), side @ m, atlas="metal"); P("span", ("band_rivet",), side @ m, atlas="metal", tex=1.4, lod_max=1)
        for i in range(7):
            P("span", ("corbel",), side @ T(-6.75 + 2.25 * i, TOP, WALL - 0.03))
        lay("span", eaves(-8, 8), side)
        for x in (-8, -4, 0, 4):
            P("span", ("rail_post", "rail_tube"), side @ T(x, DECK_TOP, 4.0), atlas="metal")
    lay("span", barrel()); P("span", ("span_core",), tex=0.12); lay("span", paving(-8, 8))
    # 一墩：水里的脚、下半截、墩帽，往上只剩前后两片贴在墙外的柱子，顶上两道石带
    # 柱面先摆：同一种料的遮蔽按第一块烘，柱面上的石头露得最全
    for side in (np.eye(4), flip):
        lay("pier", wall(-2.0, 2.0, rows(IMPOST, SLAB, 8, 7), PIER, 1.3, 0.60, ends=True), side)
        for k, out in enumerate((0.22, 0.50)):
            lay("pier", wall(-2 - out / 2, 2 + out / 2, np.linspace(SLAB, TOP, 3)[k:k + 2], PIER + out, 1.45, 0.8, ends=True, use="slab"), side)
        lay("pier", eaves(-2, 2), side); P("pier", ("rail_post", "rail_tube"), side @ T(-2, DECK_TOP, 4.0), atlas="metal")
    lay("pier", ring(2.0, 3.5, rows(0.8, 4.52, 5, 9, 0.15), 1.35, wobble=0.38), share=3); lay("pier", ring(2.42, 3.92, [4.52, IMPOST], 1.65), share=3); lay("pier", ring(2.5, 4.0, [-1.0, -0.22, 0.8], 1.75, 0.9, "foot"), share=3)
    P("pier", ("pier_core",), tex=0.12); lay("pier", paving(-2, 2)); P("deck", ("deck_core",), tex=0.10)
    # 两头：露出来的端墙和多挑出去的两米桥面
    lay("end", wall(0.02 - WALL, WALL - 0.02, ROWS, 2.0), R("y", 90)); lay("end", paving(2, 4)); P("end", ("end_core",), T(3, 0, 0), tex=0.10)
    for side in (1, -1):
        lay("end", eaves(2, 4), S(1, 1, side))
    P("lamp", ("lamp_arm",), atlas="metal", tex=1.2)
    turn = lambda i: flip if i % 2 else np.eye(4)            # 隔一个转 180 度，前后左右都换了，看不出重复
    layout = {"span": [T(x, 0, 0) @ turn(i) for i, x in enumerate(SPANS)], "pier": [T(x, 0, 0) @ turn(i) for i, x in enumerate(PIERS)], "deck": [T(x, 0, 0) for x in SPANS],
              "end": [T(50, 0, 0), T(-50, 0, 0) @ flip], "lamp": [T(-10, 4.95, 3.92)]}
    king = SPANS[KING]
    sockets = {"king_hang": (None, T(king, 11.4, 1.0)), "lamp_1": (None, T(*LAMP))} | {f"king_grip_{i + 1}": (None, T(king + x, y, z)) for i, (x, y, z) in enumerate(((-6.7, 8.4, 0.8), (6.7, 8.2, 0.8), (-5.6, 9.9, -1.0), (5.6, 9.9, -1.0)))}
    sockets |= {f"drip_{i + 1}": (None, T(x, SPRING + AY * np.sqrt(1 - ((x - c) / AX) ** 2) - 0.55, 3.6)) for i, (c, x) in enumerate((c, c + d) for c in SPANS for d in (-5.5, -2.0, 1.5, 5.0))}
    return Asset("stone_bridge", [], pl, layout=layout, sockets=sockets, cage=0.06, micro=0.05, lods=(0.5, 0.3, 0.15), lod_err=(0.02, 0.05, 0.12))


def eaves(x0, x1):
    """桥檐一边：一皮挑出来的大石。"""
    return wall(x0, x1, (TOP, DECK_TOP + 0.02), DECK, 1.75, 1.05, use="eave")


def paving(x0, x1):
    """桥面：横着铺的大石板，一排两块，中缝左右错开；和两边的桥檐之间各留一道通长的缝（效果图 05）。"""
    out = []; half = DECK - 1.05 - 0.05; xs = course(x0, x1, 2.0, wobble=0.12)
    for i, (a, b) in enumerate(zip(xs, xs[1:])):
        m = (1 if i % 2 else -1) * rng.uniform(0.35, 0.9); frame = T((a + b) / 2, DECK_TOP, 0) @ R("x", -90) @ R("z", 90)
        out += moved(frame, [stone(u, v, (a - b) / 2, (b - a) / 2, 0.0, 0.30, use="flag") for u, v in ((-half, m), (m, half))])
    return out


def measure(geo):
    p = np.concatenate([g[0] for g in geo]); mid = p[(np.abs(p[:, 0]) < 1) & (np.abs(p[:, 2]) < 2.8) & (p[:, 1] > 2)]
    return {"拱顶离水": (mid[:, 1].min(), 12.0, 0.06), "桥面高": (np.percentile(p[np.abs(p[:, 2]) < 2][:, 1], 99), 14.4, 0.06), "栏杆顶": (p[:, 1].max(), 15.55, 0.08), "桥长": (np.ptp(p[:, 0]), 108, 0.2)}


LIGHT = dict(sun=(0.62, 0.50, -0.60), sun_col=(1.7, 1.75, 1.65), env=0.8, wet=0.5, exposure=1.3, bg=((0.33, 0.39, 0.39), (0.44, 0.50, 0.49)), lamp=(-10, 3.9, -57.4), lamp_col=(26, 16, 7))
SHADOW = dict(shadow_r=26, shadow_at=(-20, 5, -62))


def scene(k):
    X = T(0, 0, k.layout()["L"]["bridge"]["z"]); return [(k.model("stone_bridge"), X), (k.model("oil_lamp"), X @ T(*LAMP))]


def compare(k):
    eye, at, fov = k.cam(4); r = k.ref("concept/04.jpg"); v = k.Viewer(r.shape[1], r.shape[0]); v.set(**LIGHT)
    k.save(k.ROOT / "review/stone_bridge_vs_ref.jpg", k.side(r, v.render([(m, m.geometry(0), X) for m, X in scene(k)], eye, at, fov=fov, ground=False, **SHADOW)))
