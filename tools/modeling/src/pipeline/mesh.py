"""网格工具：焊接、法线、切线。"""
import numpy as np


def weld(V, eps=1e-6):
    _, i, inv = np.unique(np.round(V / eps).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    return i, inv.reshape(-1)


def face_normals(V, F):
    n = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    return n


def corner_angles(V, F):
    out = np.zeros((len(F), 3))
    for k in range(3):
        a = V[F[:, (k + 1) % 3]] - V[F[:, k]]; b = V[F[:, (k + 2) % 3]] - V[F[:, k]]
        d = (a * b).sum(1) / np.maximum(np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1), 1e-20)
        out[:, k] = np.arccos(np.clip(d, -1, 1))
    return out


def normals(V, F, crease=180.0):
    """每个面角一条法线 (m,3,3)：面积乘夹角加权，夹角超过 crease 的面不互相平滑。"""
    fn = face_normals(V, F); area = np.linalg.norm(fn, axis=1); un = fn / np.maximum(area, 1e-20)[:, None]
    w = corner_angles(V, F) * area[:, None]; _, g = weld(V); gf = g[F]
    acc = np.zeros((g.max() + 1, 3))
    for k in range(3):
        np.add.at(acc, gf[:, k], un * w[:, k:k + 1])
    out = acc[gf]
    if crease < 180:
        from scipy.sparse import csr_matrix
        m = len(F); c = np.cos(np.radians(crease))
        smooth = out / np.maximum(np.linalg.norm(out, axis=2, keepdims=True), 1e-20)
        bad = np.unique(gf[((smooth * un[:, None]).sum(2) < np.cos(np.radians(crease * 0.5)))])
        inc = csr_matrix((np.ones(3 * m), (gf.reshape(-1), np.arange(3 * m))), shape=(g.max() + 1, 3 * m))
        for v in bad:
            cs = inc.indices[inc.indptr[v]:inc.indptr[v + 1]]; fs = cs // 3; ks = cs % 3
            ok = (un[fs] @ un[fs].T) > c
            out[fs, ks] = (ok[:, :, None] * (un[fs] * w[fs, ks][:, None])[None]).sum(1)
    return out / np.maximum(np.linalg.norm(out, axis=2, keepdims=True), 1e-20)


def index_corners(*attrs):
    """把逐角属性合成带索引的顶点。attrs: 每个 (m,3,k)。返回 (各属性顶点数组, F)。"""
    m = attrs[0].shape[0]; flat = [a.reshape(m * 3, -1) for a in attrs]
    key = np.concatenate([np.round(a, 5) for a in flat], 1)
    _, i, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return [a[i] for a in flat], inv.reshape(m, 3)


def tangents(V, N, uv, F):
    """逐顶点切线 (n,4)。B = cross(N,T) * w，烘焙和引擎用同一套算法。"""
    e1 = V[F[:, 1]] - V[F[:, 0]]; e2 = V[F[:, 2]] - V[F[:, 0]]
    # glTF 的 V 朝下，法线图的绿通道朝上，所以这里用 1-v
    d1 = (uv[F[:, 1]] - uv[F[:, 0]]) * [1, -1]; d2 = (uv[F[:, 2]] - uv[F[:, 0]]) * [1, -1]
    det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]; s = np.where(det >= 0, 1.0, -1.0)[:, None]
    t = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) * s; b = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) * s
    unit = lambda x: x / np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-20)
    t = unit(t); b = unit(b); w = corner_angles(V, F)
    ta = np.zeros_like(V); ba = np.zeros_like(V)
    for k in range(3):
        np.add.at(ta, F[:, k], t * w[:, k:k + 1]); np.add.at(ba, F[:, k], b * w[:, k:k + 1])
    ta -= N * (ta * N).sum(1, keepdims=True)
    bad = np.linalg.norm(ta, axis=1) < 1e-8
    ta[bad] = np.cross(N[bad], [0.0, 0.0, 1.0]) + 1e-9
    ta = unit(ta); h = np.where((np.cross(N, ta) * ba).sum(1) < 0, -1.0, 1.0)
    return np.concatenate([ta, h[:, None]], 1)


def clip(V, F, uv, n, d):
    """只留 V·n >= d 的一侧，断口敞着。镜像拼的半边用它切正中面，比布尔稳。uv 可以是 None。"""
    s = V @ np.asarray(n, float) - d; keep = s >= 0; k = keep[F].sum(1); add_v, add_uv, made, out = [], [], {}, [F[k == 3]]

    def mid(a, b):
        key = (min(a, b), max(a, b))
        if key not in made:
            a, b = key; t = s[a] / (s[a] - s[b]); made[key] = len(V) + len(add_v); add_v.append(V[a] + (V[b] - V[a]) * t)
            if uv is not None:
                add_uv.append(uv[a] + (uv[b] - uv[a]) * t)
        return made[key]
    new = []
    for f in F[(k == 1) | (k == 2)]:
        i = int(np.flatnonzero(keep[f] if keep[f].sum() == 1 else ~keep[f])[0]); a, b, c = int(f[i]), int(f[(i + 1) % 3]), int(f[(i + 2) % 3]); p, q = mid(a, b), mid(a, c)
        new += [(a, p, q)] if keep[a] else [(p, b, c), (p, c, q)]
    F = np.concatenate(out + ([np.array(new)] if new else [])); V = np.concatenate([V, np.array(add_v)]) if add_v else V
    if uv is not None and add_uv:
        uv = np.concatenate([uv, np.array(add_uv)])
    used, inv = np.unique(F, return_inverse=True)
    return V[used], inv.reshape(-1, 3), None if uv is None else uv[used]
