"""把所有部件的 UV 岛拆开，按真实面积定比例，装进一张 [0,1] 图。"""
import numpy as np
from numba import njit


def charts(F, uv):
    """按共用 UV 顶点连通分岛，返回每个面所属的岛。"""
    _, vid = np.unique(np.round(uv, 6), axis=0, return_inverse=True)
    vid = vid.reshape(-1); par = np.arange(vid.max() + 1)

    def find(a):
        while par[a] != a:
            par[a] = par[par[a]]; a = par[a]
        return a
    for a, b, c in vid[F]:
        ra, rb, rc = find(a), find(b), find(c)
        par[rb] = ra; par[find(c)] = ra
    root = np.array([find(a) for a in vid[F[:, 0]]])
    return np.unique(root, return_inverse=True)[1].reshape(-1)


def _best_rotation(p):
    """最小外接矩形的朝向，横放。"""
    from scipy.spatial import ConvexHull, QhullError
    try:
        h = p[ConvexHull(p).vertices]
    except QhullError:
        h = p
    e = np.roll(h, -1, 0) - h; best = (1e30, 0.0)
    for a in np.unique(np.round(np.arctan2(e[:, 1], e[:, 0]) % (np.pi / 2), 4)):
        c, s = np.cos(-a), np.sin(-a); q = h @ np.array([[c, s], [-s, c]])
        w, k = np.ptp(q, 0)
        if w * k < best[0] - 1e-12:
            best = (w * k, a if w >= k else a + np.pi / 2)
    c, s = np.cos(-best[1]), np.sin(-best[1])
    q = p @ np.array([[c, s], [-s, c]])
    return q - q.min(0)


@njit(cache=True)
def _profile(tri, n):
    """每一列的最低、最高格。tri: (m,3,2)，单位是格。"""
    lo = np.full(n, 1 << 30); hi = np.full(n, -1)
    for t in range(len(tri)):
        for k in range(3):
            x0, y0 = tri[t, k]; x1, y1 = tri[t, (k + 1) % 3]
            if x0 > x1:
                x0, y0, x1, y1 = x1, y1, x0, y0
            for c in range(max(0, int(x0)), min(n - 1, int(x1)) + 1):
                a = min(max(x0, float(c)), x1); b = min(max(x0, c + 1.0), x1); d = x1 - x0
                ya = y0 + (y1 - y0) * ((a - x0) / d if d > 0 else 0); yb = y0 + (y1 - y0) * ((b - x0) / d if d > 0 else 1)
                lo[c] = min(lo[c], int(min(ya, yb))); hi[c] = max(hi[c], int(max(ya, yb)))
    return lo, hi


@njit(cache=True)
def _place(sky, lo, hi, W):
    n = len(lo); best = (1 << 60, 0, 0)
    for x in range(0, W - n + 1):
        y = 0
        for c in range(n):
            if hi[c] >= 0:
                y = max(y, sky[x + c] - lo[c])
        top = 0; waste = 0
        for c in range(n):
            if hi[c] >= 0:
                top = max(top, y + hi[c]); waste += y + lo[c] - sky[x + c]
        score = top * 4000 + waste
        if score < best[0]:
            best = (score, x, y)
    return best


def pack(parts, res=1024, pad=2):
    """parts: [(V, F, uv, 权重)]。返回 (新 uv 列表, 每米多少个 UV 单位, 利用率)。"""
    items = []
    for pi, (V, F, uv, w) in enumerate(parts):
        ch = charts(F, uv)
        for c in range(ch.max() + 1):
            f = F[ch == c]; vs = np.unique(f); p = _best_rotation(uv[vs])
            rm = np.full(len(V), -1); rm[vs] = np.arange(len(vs)); lf = rm[f]
            a3 = np.linalg.norm(np.cross(V[f[:, 1]] - V[f[:, 0]], V[f[:, 2]] - V[f[:, 0]]), axis=1).sum() / 2
            d1 = p[lf[:, 1]] - p[lf[:, 0]]; d2 = p[lf[:, 2]] - p[lf[:, 0]]
            a2 = np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum() / 2
            items.append((pi, vs, lf, p * np.sqrt(max(a3, 1e-12) / max(a2, 1e-12)) * w))
    order = sorted(range(len(items)), key=lambda i: -np.ptp(items[i][3][:, 1]) * 3 - np.ptp(items[i][3][:, 0]))
    area = sum(np.prod(np.ptp(i[3], 0)) for i in items)

    def attempt(scale):
        sky = np.zeros(res, np.int64); out = {}
        for i in order:
            _, _, lf, p = items[i]; cand = []
            for flip in (0, 1):
                q = (p[:, ::-1] * [1, -1] if flip else p); q = (q - q.min(0)) * scale + pad
                n = int(np.ceil(q[:, 0].max() + pad))
                if n > res:
                    continue
                lo, hi = _profile(q[lf], n)
                # 四周留边
                l2 = lo.copy(); h2 = hi.copy()
                for d in range(1, pad + 1):
                    l2[d:] = np.minimum(l2[d:], lo[:-d]); l2[:-d] = np.minimum(l2[:-d], lo[d:])
                    h2[d:] = np.maximum(h2[d:], hi[:-d]); h2[:-d] = np.maximum(h2[:-d], hi[d:])
                l2 = l2 - pad; h2 = h2 + pad
                s, x, y = _place(sky, l2, h2, res)
                cand.append((s, x, y, l2, h2, q, n))
            if not cand:
                return None
            s, x, y, l2, h2, q, n = min(cand, key=lambda c: c[0])
            m = h2 >= 0
            sky[x:x + n][m] = y + h2[m] + 1
            if sky.max() > res:
                return None
            out[i] = q + [x, y]
        return out
    lo, hi = 0.3 * res / np.sqrt(area), 1.3 * res / np.sqrt(area); best = None
    for _ in range(9):
        mid = (lo + hi) / 2; r = attempt(mid)
        if r is None:
            hi = mid
        else:
            lo = mid; best = (mid, r)
    if best is None:
        raise RuntimeError("UV 装不下")
    scale, pos = best; out = [np.zeros_like(p[2]) for p in parts]; used = 0.0
    for i, q in pos.items():
        pi, vs, lf, _ = items[i]; out[pi][vs] = q / res
        d1 = q[lf[:, 1]] - q[lf[:, 0]]; d2 = q[lf[:, 2]] - q[lf[:, 0]]
        used += np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum() / 2
    return out, scale / res, used / res ** 2
