"""精钢捕鲸钩。照 char_barto.jpg；握点和朝向见 _barto.py，钩尖弯向 +Z。钩身是一条扁钢：外缘厚、起一道棱，往里磨成刃。"""
import numpy as np

from assets._soft import spline
from pipeline.sculta import ROOT
from pipeline.xf import R, T

from ._barto import VIEW, grip_size, put, side_by_side, tool, wrapped  # noqa: F401
from ._wear import cast, worn

# 效果图放大 2.38 倍后描的轮廓（像素），从护手到钩尖：外缘一点、对着的内缘一点
OUTER = [(1690, 153), (1755, 166), (1800, 176), (1842, 186), (1882, 172), (1926, 214), (1957, 275), (1969, 345), (1956, 418), (1921, 480), (1870, 520), (1810, 541), (1752, 524), (1710, 470), (1682, 388)]
INNER = [(1677, 205), (1741, 223), (1780, 242), (1822, 250), (1864, 256), (1895, 288), (1909, 330), (1911, 374), (1899, 418), (1874, 454), (1842, 478), (1802, 487), (1762, 470), (1728, 436), (1681, 385)]
PALM, SCALE, AXIS = np.array([1531, 140.6]), 1245.0, np.radians(14.0)      # 掌心的像素、每米多少像素、柄在图里往下斜多少
# 截面：(从外缘 0 到内缘 1, 半厚 米)
PROFILE = [(0.0, 0.0050), (0.10, 0.0098), (0.42, 0.0112), (0.80, 0.0052), (1.0, 0.0012)]
STEPS = 56


def outline(px):
    """像素 -> 部件坐标里的 (高, 往前)，再按弧长匀成 STEPS 个点；拐角处的折点照样留得住。"""
    d = (np.array(px, float) - PALM) / SCALE; c, s = np.cos(AXIS), np.sin(AXIS); return np.stack([d @ [c, s], d @ [-s, c]], 1)


def rails():
    """外缘和内缘，点对点对齐。"""
    o, i = outline(OUTER), outline(INNER); t = np.linspace(0, len(o) - 1, STEPS)
    out = []
    for q in (o, i):
        c, n = spline(np.c_[q, np.zeros(len(q))]); f = c(np.linspace(0, n, 4000))[:, :2]; at = [np.abs(f - p).sum(1).argmin() for p in q]
        out.append(f[np.interp(t, np.arange(len(q)), at).round().astype(int)])
    return out


def bar():
    """钩身拉直以后：各站的 (沿中线走了多远, 宽)。"""
    o, i = rails(); m = 0.6 * o + 0.4 * i; return np.r_[0, np.cumsum(np.linalg.norm(np.diff(m, axis=0), axis=1))], np.linalg.norm(i - o, axis=1)


def write_blade():
    """直的扁钢，一站一个截面；弯是在 bend 里弯的。"""
    ring = [(f, h) for f, h in PROFILE] + [(f, -h) for f, h in PROFILE[::-1]]; rows = []
    for s, w in zip(*bar()):
        k = min(1.0, w / 0.045) ** 0.8; rows.append(f"({s:.5f}, [" + ", ".join(f"({h * k:.5f}, {-f * w:.5f})" for f, h in ring) + "])")
    (ROOT / "src/sculta/barto_hook/blade.sculta").write_text("# 由 src/assets/barto_hook.py 的 write_blade() 写出，不要手改。拉直的钩身，沿 +Z\nblade = loft([" + ",\n  ".join(rows) + '], exact=true) | mat("steel_hook")\n', encoding="utf8", newline="\n")


def bend(V):
    """直扁钢弯到描好的轮廓上：长向走中线，横向从外缘到内缘。"""
    (o, i), (s, w) = rails(), bar(); at = lambda q: np.stack([np.interp(V[:, 1], s, q[:, k]) for k in (0, 1)], 1); a, b = at(o), at(i); return np.c_[V[:, 0], a + (b - a) * (V[:, 2] / np.interp(V[:, 1], s, w))[:, None]]


def prepare(parts):
    for q in ("lo", "hi"):
        parts["blade"][q][2][:] = [(m, bend(V), F, uv) for m, V, F, uv in parts["blade"][q][2]]
    worn(WEAR)(parts)


WEAR = {"blade": (0.0024, cast(0.035, 0.0006, 0.0010, 1)), "grip": (0.0022, wrapped(0.0125, 0.0030)), "ferrule": (0.003, cast(0.03, 0.0005, 0.0008, 3)), "ring": (0.002, cast(0.03, 0.0004, 0.0008, 4))}


def make():
    write_blade(); o, i = rails(); tip = (o[-1] + i[-1]) / 2; k = STEPS * 2 // 3
    pl = put(("blade",), touch=1.0, tex=1.2) + put(("ferrule", "butt"), touch=0.4) + put(("ring",), touch=0.6) + put(("ferrule_rivet",), lod_max=1) + put(("grip",), grain=(0, 1, 0), uv="tube", touch=1.0)
    return tool("barto_hook", pl, prepare=prepare, sockets={"ring": (None, T(0, -0.150, 0)), "tip": (None, T(0, *tip)), "bite": (None, T(0, *i[k]))})


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); B = P[P[:, 1] > 0.16]
    return {"钩身往前": (B[:, 2].max(), 0.261, 0.01), "钩身厚": (np.ptp(B[:, 0]), 0.0224, 0.002), "全长": (np.ptp(P[:, 1]), 0.576, 0.01), **grip_size(geo, 0.0443, 0.0377)}


def compare(k):
    side_by_side(k, "barto_hook", (0.15, 0.53, 0.50, 0.74), (-1.4, 0.35, 0.35), (0, 0.12, 0.12), fov=22, roll=90 + 14)
