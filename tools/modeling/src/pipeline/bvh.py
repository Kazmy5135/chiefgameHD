"""在 CPU 上建 BVH，摊平给 GPU 用。"""
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from numba import njit


@njit(cache=True, nogil=True)
def _build(lo, hi, cen, leaf):
    n = len(cen); order = np.arange(n); cap = 2 * n + 1
    nmin = np.zeros((cap, 4), np.float32); nmax = np.zeros((cap, 4), np.float32)
    # 节点：w0 = 左子或起点，w1 = 数量（0 表示内部节点）
    stack = [(0, 0, n)]; cnt = 1
    while stack:
        ni, a, b = stack.pop(); ids = order[a:b]
        mn = np.full(3, 1e30); mx = np.full(3, -1e30); cmn = np.full(3, 1e30); cmx = np.full(3, -1e30)
        for i in ids:
            for k in range(3):
                mn[k] = min(mn[k], lo[i, k]); mx[k] = max(mx[k], hi[i, k])
                cmn[k] = min(cmn[k], cen[i, k]); cmx[k] = max(cmx[k], cen[i, k])
        for k in range(3):
            nmin[ni, k] = mn[k]; nmax[ni, k] = mx[k]
        if b - a <= leaf:
            nmin[ni, 3] = a; nmax[ni, 3] = b - a; continue
        # 16 个桶的 SAH
        bc = 1e30; bk = -1; bs = 0
        for k in range(3):
            ext = cmx[k] - cmn[k]
            if ext < 1e-9:
                continue
            bn = np.zeros(16, np.int64); bl = np.full((16, 3), 1e30); bh = np.full((16, 3), -1e30)
            for i in ids:
                q = min(15, int((cen[i, k] - cmn[k]) / ext * 16)); bn[q] += 1
                for j in range(3):
                    bl[q, j] = min(bl[q, j], lo[i, j]); bh[q, j] = max(bh[q, j], hi[i, j])
            la = np.zeros(16); ln = np.zeros(16)
            l = np.full(3, 1e30); h = np.full(3, -1e30); c = 0
            for q in range(16):
                for j in range(3):
                    l[j] = min(l[j], bl[q, j]); h[j] = max(h[j], bh[q, j])
                c += bn[q]; d = h - l
                la[q] = (d[0] * d[1] + d[1] * d[2] + d[2] * d[0]) if c else 0; ln[q] = c
            l[:] = 1e30; h[:] = -1e30; c = 0
            for q in range(15, 0, -1):
                for j in range(3):
                    l[j] = min(l[j], bl[q, j]); h[j] = max(h[j], bh[q, j])
                c += bn[q]
                if c == 0 or ln[q - 1] == 0:
                    continue
                d = h - l; cost = la[q - 1] * ln[q - 1] + (d[0] * d[1] + d[1] * d[2] + d[2] * d[0]) * c
                if cost < bc:
                    bc = cost; bk = k; bs = q
        if bk < 0:
            m = (a + b) // 2
        else:
            ext = cmx[bk] - cmn[bk]; i = a; j = b - 1
            while i <= j:
                if min(15, int((cen[order[i], bk] - cmn[bk]) / ext * 16)) < bs:
                    i += 1
                else:
                    t = order[i]; order[i] = order[j]; order[j] = t; j -= 1
            m = i
            if m == a or m == b:
                m = (a + b) // 2
        nmin[ni, 3] = cnt; nmax[ni, 3] = 0
        stack.append((cnt, a, m)); stack.append((cnt + 1, m, b)); cnt += 2
    return nmin[:cnt], nmax[:cnt], order


def build(tri, leaf=4):
    """tri: (n,3,3)。返回 (节点 (k,8) float32, 三角顺序)。面多时先对半切三次，八块分头建再拼起来。"""
    lo = tri.min(1); hi = tri.max(1); cen = (lo + hi) / 2
    if len(tri) < 200_000:
        a, b, o = _build(lo, hi, cen, leaf); return np.concatenate([a, b], 1), o
    parts = [np.arange(len(tri))]
    for _ in range(3):
        nxt = []
        for ids in parts:
            c = cen[ids]; k = int(np.argmax(np.ptp(c, axis=0))); r = np.argpartition(c[:, k], len(ids) // 2); nxt += [ids[r[:len(ids) // 2]], ids[r[len(ids) // 2:]]]
        parts = nxt
    with ThreadPoolExecutor(4) as ex:
        subs = list(ex.map(lambda ids: _build(lo[ids], hi[ids], cen[ids], leaf), parts))
    # 顶上 15 个节点按堆排：i 的两个孩子是 2i+1、2i+2，最后 8 个是各块的根；块里其余节点接在后面
    top = np.zeros((15, 8), np.float32); rest = []; base = 15; start = 0
    for i, (a, b, _) in enumerate(subs):
        node = np.concatenate([a, b], 1); inner = node[:, 7] == 0
        node[inner, 3] += base - 1; node[~inner, 3] += start             # 内部节点指向孩子，叶子指向三角
        top[7 + i] = node[0]; rest.append(node[1:]); base += len(node) - 1; start += len(parts[i])
    for i in range(6, -1, -1):
        l, r = top[2 * i + 1], top[2 * i + 2]; top[i, :3] = np.minimum(l[:3], r[:3]); top[i, 4:7] = np.maximum(l[4:7], r[4:7]); top[i, 3] = 2 * i + 1
    return np.concatenate([top, *rest]), np.concatenate([ids[o] for ids, (_, _, o) in zip(parts, subs)])
