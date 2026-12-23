"""把 Sculta 部件装成一件资产：摆放、绑骨、展 UV、烘焙、分级、写 GLB。"""
import json
import re
import subprocess
import time
from dataclasses import dataclass, field

import cv2
import numpy as np

from . import glb, mesh, sculta, surface, uvpack, xf
from .bake import Baker, dilate
from .slots import slot

OUT = sculta.ROOT / "out"
CACHE = sculta.ROOT / ".cache"


@dataclass
class Bone:
    name: str
    parent: str | None
    M: np.ndarray            # 静止姿势的世界矩阵


@dataclass
class Place:
    part: str                # Sculta 部件名；inst() 出来的一组写共同前缀
    M: np.ndarray = field(default_factory=lambda: np.eye(4))
    bone: str = "root"
    blend: tuple | None = None   # 软连接：(另一根骨骼, 局部 y 从, 到)，沿局部 Y 从 bone 过渡到它
    group: str = "body"          # 遮蔽组：同组之间互相挡光
    tex: float = 1.0             # 贴图精度倍率
    lod_max: int = 9             # 这一级以后不再画
    lod_min: int = 0             # 这一级以前不画：同一位置近处摆细的、远处换粗的
    atlas: str = "a"             # 用哪一套贴图；一套 2048，放不下就分两套
    variant: int = 0             # 同一个部件要不同的磕碰和遮蔽时给不同的号，各占一份 UV
    keep: object = None          # 函数 (面心 (m,3), 单位面法线 (m,3)) -> 留哪些面；已乘 M。只裁低模，去掉看不见的内壁
    skin: object = None          # 函数 (顶点 (n,3)) -> (骨骼名列表, 权重 (n,k))；已乘 M。一条软的跨很多根骨头时用，取最大的 4 根
    # 以下给引擎的材质库用，一般不用填
    grain: tuple | None = None   # 花纹顺着哪个方向（部件局部坐标，从根到尖）；不填就取每块料最长的方向
    uv: str | None = None        # 米制 UV 的铺法：plain eye pane tube ring flame rope keep；ring 是绕 Y 轴一圈的箍和卷边；不填按材质定
    uv_r: float | None = None    # eye：虹膜半径；pane：圆窗半径；tube、rope：管子半径。米
    touch: float = 0.0           # 金属：常被手摸、来回滑的地方，1 磨得最亮
    near: float = 0.0            # 遮罩 A 至少这么多。肉：关节发红的地方填 1；填 -1 关掉自动标的（指甲贴着肉，但不该像牙根那样发褐）
    fastener: bool | None = None # 算不算铆钉、螺栓：根部周围会积锈。不填自动认；7 厘米半径以上的要名字带 rivet、bolt、rv
    near_y: float | None = None  # 石头：水线、泥线的世界高度
    tone: float | None = None    # 按块随机的材质（木、石、iron_deck）：这块料的 B 直接用这个数，0–1；不填就抽随机数。想让深浅铺匀、相邻错开时用
    mask: object = None          # 函数 (部件局部坐标的点 (n,3), 烘好的 RGBA (n,4)，0–1) -> (n,4)：改这个部件的遮罩图，顶点色跟着变。几处摆放共用一份图，按第一处的算；要不同就给不同的 variant
    color: object = None         # 函数 (部件局部坐标的顶点 (n,3)) -> (n,4)，0–1：顶点色整个换成它，每次摆放各算一次。给只读顶点色的材质（水草）用
    lock: object = None          # 函数 (部件局部坐标的顶点 (n,3)) -> (n,) 真假：各级减面都不许动的点。会弯的直管子要整圈整圈地锁，不然静止时是直的，沿长向会被减光，远处几级一弯就成折线。几处摆放共用一份网格，按第一处的算


@dataclass
class Asset:
    name: str
    bones: list              # 静态件留空
    places: list             # 静态件的 bone 写「件」的名字，矩阵相对这个件
    layout: dict = field(default_factory=dict)     # 静态件：件名 -> [世界矩阵]，第一个用来烘焙
    prepare: object = None       # 函数 (parts)：就地加工 Sculta 出的网格。parts[部件名]["lo"/"hi"][2] 是 [(材质, V, F, uv)]；高模的 uv 换成 (n,1) 就是自定义遮罩，进遮罩的 A 通道
    extra: tuple = ()            # 还要装进来的别的 Sculta 目录名（人的头和身体分开做，最后合成一件）；部件名不能重
    clips: dict = field(default_factory=dict)      # 名字 -> (时长, fps, 函数 t -> {骨骼: 局部矩阵})
    sockets: dict = field(default_factory=dict)    # 名字 -> (骨骼, 世界矩阵)。节点叫 socket_<名字>；脚尖 *_foot、钳尖 *_point 原样
    rig_notes: dict = field(default_factory=dict)
    res: int | dict = 2048       # 每套贴图的边长；几套图不一样大就写 {图集名: 边长}，按最大的烘再缩小
    lods: tuple = (0.38, 0.16, 0.05)
    lod_err: tuple = (0.004, 0.012, 0.03)          # 各级减面允许的偏差，米；薄板件别超过压条的厚度，不然露缝
    cage: float = 0.03
    micro: float = 0.018         # 两块料相接的缝有多宽算凹处，米；大件要放大

    reach: float | None = None   # 不再用：遮蔽统一看 0.5 米。留着只为旧脚本不报错
    glow: dict | None = None     # 不再用：发光由引擎的材质配置定

    @property
    def skinned(self):
        return bool(self.bones)


# 每种材质、每套图集一个 draw
draw_key = lambda u: (u["place"].atlas, u["mats"][0])


def log(t0, msg):
    print(f"  [{time.time() - t0:5.1f}s] {msg}", flush=True)


def load_units(asset, work):
    parts = {}
    for src in (asset.name, *asset.extra):
        own = src == asset.name; files = sculta.build(src, work if own else work / src); tag = "" if own else src + "/"
        for q in ("lo", "hi"):
            for f in files[q]:
                meshes, nodes = glb.read_parts(f)
                for name, mi, M in nodes:
                    if not own and q in parts.get(name, {}):
                        raise ValueError(f"{src} 的部件 {name} 和别的目录重名")
                    parts.setdefault(name, {})[q] = (tag + f.stem.split(".")[0], mi, meshes[mi], M)
    return parts


def nodes_of(parts, name):
    if name in parts:
        return [name]
    r = sorted((n for n in parts if re.fullmatch(re.escape(name) + r"_\d+", n)), key=lambda n: int(n.rsplit("_", 1)[1]))
    if not r:
        raise KeyError(f"Sculta 脚本里没有部件 {name}")
    return r


def build(asset, ss=2, spp=64, bake=True, crease=70.0):
    t0 = time.time(); res = max(asset.res.values()) if isinstance(asset.res, dict) else asset.res; work = CACHE / asset.name; out = OUT / asset.name; out.mkdir(parents=True, exist_ok=True)
    parts = load_units(asset, work); log(t0, f"Sculta 出形体：{len(parts)} 个节点")
    if asset.prepare:
        asset.prepare(parts); log(t0, "形体加工")
    used = set()
    # --- 部件单元：同一个低模网格只展一次 UV、只烘一次
    units, uidx, insts = [], {}, []
    for pl in asset.places:
        for n in nodes_of(parts, pl.part):
            used.add(n); lo = parts[n]["lo"]
            if pl.tone is not None and not (0 <= pl.tone <= 1 and all(surface.per_piece(surface.material(p[0])) for p in lo[2])):
                raise ValueError(f"部件 {n} 的 tone 只能是 0–1，而且只给按块随机的材质用（木、石、iron_deck）")
            key = (lo[0], lo[1], pl.atlas, pl.variant)
            M = pl.M @ lo[3]; W = M if asset.skinned else asset.layout[pl.bone][0] @ M
            if key not in uidx:
                uidx[key] = len(units)
                prim = lo[2]
                off = np.cumsum([0] + [len(p[1]) for p in prim[:-1]])
                V, F = np.concatenate([p[1] for p in prim]), np.concatenate([p[2] + o for p, o in zip(prim, off)])
                if pl.keep:
                    c = xf.apply(M, V)[F]; fn = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0]) * np.sign(np.linalg.det(M[:3, :3])); F = F[pl.keep(c.mean(1), fn / np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-20))]
                    if not len(F):
                        raise ValueError(f"部件 {n} 的 keep 把面全裁掉了")
                units.append(dict(name=n, V=V, F=F, uv=np.concatenate([p[3] for p in prim]), mats=[surface.material(p[0]) for p in prim], place=pl, M=W, L=lo[3]))
            insts.append((uidx[key], pl, M, lo[3]))
    lost = sorted(set(parts) - used)
    if lost:
        print("  注意：这些部件没有摆放：", lost)
    atlases = sorted({u["place"].atlas for u in units}); info = {}
    for a in atlases:
        us = [u for u in units if u["place"].atlas == a]
        uv, dens, util = uvpack.pack([(u["V"], u["F"], u["uv"], u["place"].tex) for u in us], res=1024, pad=2); info[a] = {"px_per_cm": round(float(dens) * res / 100, 1), "utilization": round(float(util), 2)}
        for u, q in zip(us, uv):
            u["q"] = q
    for u in units:
        q = u["q"]
        n = mesh.normals(u["V"], u["F"], crease); smooth = mesh.normals(u["V"], u["F"])
        f = u["F"]; pl = u["place"]; name = u["mats"][0]; m = np.linalg.inv(u["L"]); X = u["M"] @ m
        if len(set(u["mats"])) > 1:
            raise ValueError(f"部件 {u['name']} 用了几种材质，请拆成几个部件：{u['mats']}")
        c0 = surface.metric_uv(u["V"], f, u["uv"], u["L"], X, surface.uv_mode(name, pl.uv), pl.grain, pl.uv_r)
        (p, nn, sn, t, t0_), F = mesh.index_corners(u["V"][f], n, smooth, q[f], c0)
        # 去掉退化三角
        ok = (F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2]); F = F[ok]
        u.update(P=p, N=nn, S=sn, uv=t, uv0=t0_, F=F, T=mesh.tangents(p, nn, t0_, F), piece=surface.pieces(p, F))
    log(t0, f"UV：{len(units)} 个单元，{sum(len(u['F']) for u in units)} 三角，{info}")
    stats = {"texture": res, "atlases": info}
    if bake:
        with slot("bake"):
            maps, bs = do_bake(asset, parts, units, insts, atlases, res, ss, spp)
        stats["hi_tris"] = bs.pop("hi_tris"); stats["bake_miss"] = round(bs["miss"], 4)
        log(t0, f"烘焙 {res}：高模 {stats['hi_tris']} 三角，没打中 {bs['miss']:.2%}")
        write_maps(asset, maps, out); log(t0, "写贴图")
    masks = {a: read_mask(out / f"{asset.name}_{a}_mask.png").astype("f4") for a in atlases}
    for u in units:
        u["C"] = sample_mask(u, masks[u["place"].atlas])
    lods = simplify(units, asset.lods, asset.lod_err, work); log(t0, "分级减面")
    stats["tris"] = write_glb(asset, units, insts, lods, out); log(t0, f"GLB：各级三角 {stats['tris']}")
    stats["bones"] = len(asset.bones); stats["draws"] = len({draw_key(u) for u in units})
    (out / f"{asset.name}.lods.json").write_text(json.dumps({"errors": list(asset.lod_err)}), encoding="utf8")       # 给引擎的导入命令
    (out / f"{asset.name}.stats.json").write_text(json.dumps(stats, ensure_ascii=False, indent=1), encoding="utf8")
    return stats


def xform_dirs(M, N):
    A = np.linalg.inv(M[:3, :3]).T; r = N @ A.T
    return r / np.maximum(np.linalg.norm(r, axis=-1, keepdims=True), 1e-20)


def do_bake(asset, parts, units, insts, atlases, res, ss, spp):
    gnames = sorted({p.group for p in asset.places}); gbit = {g: 1 << i for i, g in enumerate(gnames)}
    los = {a: {k: [] for k in ("P", "S", "N", "T", "uv", "unit")} for a in atlases}
    for i, u in enumerate(units):
        lo = los[u["place"].atlas]
        M = u["M"]; f = u["F"].reshape(-1); flip = np.linalg.det(M[:3, :3]) < 0
        lo["P"].append(xf.apply(M, u["P"])[f]); lo["S"].append(xform_dirs(M, u["S"])[f]); lo["N"].append(xform_dirs(M, u["N"])[f])
        td = u["T"][:, :3] @ M[:3, :3].T; td /= np.maximum(np.linalg.norm(td, axis=1, keepdims=True), 1e-20)
        lo["T"].append(np.concatenate([td, u["T"][:, 3:] * (-1 if flip else 1)], 1)[f])
        lo["uv"].append(u["uv"][f]); lo["unit"].append(np.full(len(f), i))
    los = {a: {k: np.concatenate(v) for k, v in lo.items()} for a, lo in los.items()}
    hi = {k: [] for k in ("tri", "nrm", "unit", "group", "mat", "own")}; fas = []; seen = set(); cache = {}
    names = [(pl, n) for pl in asset.places for n in nodes_of(parts, pl.part)]
    for (ui, pl, _, _), (_, n) in zip(insts, names):
        h = parts[n]["hi"]; M = pl.M @ h[3]; key = (h[0], h[1])
        if key not in cache:
            off = np.cumsum([0] + [len(p[1]) for p in h[2][:-1]])
            V = np.concatenate([p[1] for p in h[2]]); F = np.concatenate([p[2] + o for p, o in zip(h[2], off)])
            mid = surface.preview_id(surface.material(h[2][0][0])); metal = surface.kind(surface.material(h[2][0][0])) == "metal"
            cache[key] = (V, F, mesh.normals(V, F, 50.0), np.full(len(F), mid), surface.fasteners(V, F) if metal else [], np.concatenate([p[3][:, 0] if p[3] is not None and p[3].shape[1] == 1 else np.zeros(len(p[1])) for p in h[2]]))
        V, F, N, mt, fs, own = cache[key]; first = ui not in seen; seen.add(ui)
        # 静态件把左右邻居也放进来挡光，接缝两边的遮蔽才接得上
        for k, base in enumerate([np.eye(4)] if asset.skinned else asset.layout[pl.bone][:3]):
            Mw = base @ M; hi["tri"].append(xf.apply(Mw, V)[F]); hi["nrm"].append(xform_dirs(Mw, N)); hi["mat"].append(mt); hi["own"].append(own[F])
            k3 = np.cbrt(abs(np.linalg.det(Mw[:3, :3]))); fas += [(xf.apply(Mw, c[None])[0], r * k3, xform_dirs(Mw, ax[None])[0]) for c, r, ax in fs if surface.is_fastener(pl.part, r * k3, pl.fastener)]
            hi["unit"].append(np.full(len(F), ui if first and k == 0 else -1)); hi["group"].append(np.full(len(F), gbit[pl.group]))
    hi = {k: np.concatenate(v) for k, v in hi.items()}
    maps, st = Baker().bake(los, hi, [gbit[u["place"].group] for u in units], res=res, ss=ss, spp=spp, cage=asset.cage, micro=asset.micro)
    st["hi_tris"] = len(hi["tri"]); st["fasteners"] = len(fas)
    # 软肉在哪：角质靠近它的地方要发红
    ids = [surface.preview_id(n) for n in surface.MATERIALS if surface.kind(n) == "flesh"]; soft = hi["tri"][np.isin(hi["mat"], ids)].mean(1)[::3] if np.isin(hi["mat"], ids).any() else np.zeros((0, 3))
    maps = {a: (normal, finish_mask(units, fas, soft, *rest)) for a, (normal, *rest) in maps.items()}
    if isinstance(asset.res, dict):
        maps = {a: tuple(im if im.shape[0] == n else cv2.resize(im, (n, n), interpolation=cv2.INTER_AREA) for im, n in zip(v, (asset.res[a], asset.res[a] // 2))) for a, v in maps.items()}
    return maps, st


def finish_mask(units, fas, soft, base, pos, own, cover):
    """B、A 两个通道的意思随材质变，照材质库 README 第 2 节填。"""
    ui = np.where(cover, pos[:, :, 3] - 1, 0).astype(int); kinds = np.array([surface.kind(u["mats"][0]) for u in units]); per = lambda f: np.array([f(u["place"]) for u in units], float)[ui]
    k = np.where(cover, kinds[ui], ""); P = pos[:, :, :3]; B = np.zeros(cover.shape); A = np.zeros(cover.shape); thin = base[:, :, 2] / 255.0
    m = k == "metal"; B[m] = per(lambda p: p.touch)[m]; A[m] = surface.near_fasteners(P[m], fas)
    m = k == "wood"; A[m] = surface.near_fasteners(P[m], fas)
    m = k == "horn"; B[m] = thin[m]; A[m] = surface.near_points(P[m], soft, 0.015, 0.08)
    m = k == "flesh"; B[m] = thin[m]
    B[cover & np.array([u["mats"][0] == "human_skin" for u in units])[ui]] = 0      # 人皮的 B 是胡茬多浓，要的部件用 Place.mask 自己填
    m = k == "cloth"; B[m] = per(lambda p: p.touch)[m]                          # 衣服的 B 是常磨的地方
    for i in np.flatnonzero(kinds == "pane"):
        u = units[i]; m = cover & (ui == i); q = xf.apply(np.linalg.inv(u["M"] @ np.linalg.inv(u["L"])), P[m]) * np.linalg.norm((u["M"] @ np.linalg.inv(u["L"]))[:3, :3], axis=0)
        r = np.hypot(q[:, 0], q[:, 1]); A[m] = surface.ramp(-0.04, 0.0, r - (u["place"].uv_r or r.max(initial=0)))
    near = per(lambda p: p.near); A = np.where(near < 0, 0, A); A = np.maximum(A, np.where(cover, np.maximum(near, own), 0)); ba = np.round(np.stack([B, A], -1) * 255).astype(np.uint8)
    rg = base[:, :, :2].copy()
    for i, u in enumerate(units):
        m = cover & (ui == i)
        if u["place"].mask and m.any():
            new = np.asarray(u["place"].mask(xf.apply(np.linalg.inv(u["M"] @ np.linalg.inv(u["L"])), P[m]), np.concatenate([rg[m], ba[m]], 1) / 255.0))
            if new.shape != (m.sum(), 4):
                raise ValueError(f"部件 {u['name']} 的 mask 要返回 (n,4)，现在是 {new.shape}")
            new = np.round(np.clip(new, 0, 1) * 255).astype(np.uint8); rg[m] = new[:, :2]; ba[m] = new[:, 2:]
    if any(u["place"].mask for u in units):     # 改过的部件，岛外那圈也换成新的；别的部件一个像素不动
        old, new = dilate(base[:, :, :2], cover), dilate(rg, cover); rg = np.where((old != new).any(-1, keepdims=True), new, base[:, :, :2])
    return np.concatenate([rg, dilate(ba, cover)], 2)


def write_maps(asset, maps, out):
    """PNG 原图：法线整幅，遮罩半幅。进引擎时由导入脚本压成 KTX2。"""
    for p in out.glob("*.png"):
        p.unlink()
    for a, (normal, mask) in maps.items():
        cv2.imwrite(str(out / f"{asset.name}_{a}_normal.png"), cv2.cvtColor(normal, cv2.COLOR_RGBA2BGR), [cv2.IMWRITE_PNG_COMPRESSION, 3])
        cv2.imwrite(str(out / f"{asset.name}_{a}_mask.png"), cv2.cvtColor(mask, cv2.COLOR_RGBA2BGRA), [cv2.IMWRITE_PNG_COMPRESSION, 3])


def read_mask(p):
    """没烘过就是中性值。"""
    if not p.exists():
        return np.tile(np.array([0.5, 1, 0, 0]), (2, 2, 1))
    return cv2.cvtColor(cv2.imread(str(p), cv2.IMREAD_UNCHANGED), cv2.COLOR_BGRA2RGBA) / 255.0


def sample_mask(u, im):
    """遮罩图采到顶点上。只在顶点自己的面里取样，从角往重心缩：拼缝上的顶点才不会混进隔壁侧面的黑。"""
    f = u["F"].reshape(-1); t = u["uv"][u["F"]]; mid = t.mean(1, keepdims=True); c = np.zeros((len(u["P"]), 4)); n = np.maximum(np.bincount(f, minlength=len(c)), 1) * 3
    for k in (0.12, 0.35, 0.6):
        q = ((t + (mid - t) * k).reshape(-1, 2) * im.shape[0] - 0.5).astype("f4")
        s = np.concatenate([cv2.remap(im, x[:, :1], x[:, 1:], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE).reshape(-1, 4) for x in np.array_split(q, len(q) // 30000 + 1)])      # remap 一次最多 32767 行
        c += np.stack([np.bincount(f, s[:, i], len(c)) for i in range(4)], 1)
    return c / n[:, None]


def vertex_masks(u, X, seed, tone=None):
    """顶点色。木石和铺地铁板的 B 是每块料一个随机数，石头的 A 是离水线多近，随摆放变，只存在这里。"""
    pl = u["place"]; k = surface.kind(u["mats"][0]); c = u["C"].copy()
    if tone is not None:
        c[:, 2] = tone
    elif surface.per_piece(u["mats"][0]):
        c[:, 2] = 0.9 * np.random.default_rng(seed).random(u["piece"].max() + 1)[u["piece"]]
    if k == "stone" and pl.near_y is not None:
        c[:, 3] = 1 - surface.ramp(0.05, 0.40, np.abs(xf.apply(X, u["P"])[:, 1] - pl.near_y))
    return c


def simplify(units, ratios, errors, work):
    if not ratios:
        return [[] for _ in units]
    blob = bytearray(); jobs = []
    for u in units:
        j = {"nv": len(u["P"]), "nf": len(u["F"]), "targets": list(ratios), "errors": list(errors)}
        j["v"] = len(blob); blob += u["P"].astype("<f4").tobytes()
        j["a"] = len(blob); blob += np.concatenate([u["N"], u["uv"]], 1).astype("<f4").tobytes()
        j["f"] = len(blob); blob += u["F"].astype("<u4").tobytes()
        if "place" in u and u["place"].lock:          # 资产脚本自己调 simplify 时没有 place
            j["k"] = len(blob); k = np.asarray(u["place"].lock(xf.apply(u["L"], u["P"])), "u1"); blob += k.tobytes() + bytes(-len(k) % 4)
        jobs.append(j)
    (work / "lod.json").write_text(json.dumps(jobs)); (work / "lod.bin").write_bytes(blob)
    r = subprocess.run(["node", str(sculta.ROOT / "src/pipeline/lod.mjs"), str(work / "lod.json"), str(work / "lod.bin"), str(work / "lod.out")],
                       capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr[-2000:])
    idx = np.frombuffer((work / "lod.out").read_bytes(), "<u4"); res = []; o = 0
    for row in json.loads(r.stdout):
        fs = []
        for n in row:
            fs.append(idx[o:o + n].reshape(-1, 3).astype(np.int64)); o += n
        res.append(fs)
    return res


def write_glb(asset, units, insts, lods, out):
    """每级一个 GLB：引擎会画场景里的所有节点，所以不能把几级放在一起。第 0 级带动作和挂点，其余只有网格和骨架。"""
    return [write_lod(asset, units, insts, lods, out, i) for i in range(len(asset.lods) + 1)]


def make_materials(w, asset, keys, out, embed):
    """材质名直接是材质库的配置名；几套图集时用 # 隔开，引擎按名字认材质，同名会撞。
    法线图和遮罩图用第二套 UV，嵌在第 0 级里；遮罩挂在 occlusionTexture 上，四个通道的意思见材质库 README。"""
    many = len({a for a, _ in keys}) > 1; tex = {}; res = {}
    for a in sorted({k[0] for k in keys}) if embed else ():
        for n in ("normal", "mask"):
            p = out / f"{asset.name}_{a}_{n}.png"
            if p.exists():
                tex[a, n] = {"index": w.image(p.read_bytes(), p.stem, "image/png"), "texCoord": 1}
    for a, k in keys:
        d = {"name": f"materials/{k}" + (f"#{a}" if many else ""), "doubleSided": True, "extras": {"maps": {n: f"{asset.name}_{a}_{n}" for n in ("normal", "mask")}}}
        d |= {g: tex[a, n] for g, n in (("normalTexture", "normal"), ("occlusionTexture", "mask")) if (a, n) in tex}; res[a, k] = w.add("materials", d)
    return res


def write_lod(asset, units, insts, lods, out, lod):
    w = glb.Writer("chief-assets pipeline (geometry: Sculta 0.4.7)")
    keys = sorted({draw_key(u) for u in units}); mat = make_materials(w, asset, keys, out, lod == 0)
    root = w.add("nodes", {"name": asset.name, "children": []}); w.js["scenes"][0] = {"name": asset.name, "nodes": [root]}
    bi = {b.name: i for i, b in enumerate(asset.bones)}; bw = {b.name: b.M for b in asset.bones}; bnode = {}; skin = None
    for b in asset.bones:
        n = {"name": b.name}; put_trs(n, np.linalg.inv(bw[b.parent]) @ b.M if b.parent else b.M); bnode[b.name] = w.add("nodes", n)
        w.js["nodes"][bnode[b.parent] if b.parent else root].setdefault("children", []).append(bnode[b.name])
    for s, (b, M) in asset.sockets.items() if lod == 0 else ():
        n = {"name": s if s.endswith(("_foot", "_point")) else f"socket_{s}"}; put_trs(n, (np.linalg.inv(bw[b]) if b else np.eye(4)) @ M)
        w.js["nodes"][bnode[b] if b else root].setdefault("children", []).append(w.add("nodes", n))
    if asset.skinned:
        ibm = np.stack([np.linalg.inv(b.M).T.reshape(16) for b in asset.bones]).astype("<f4")
        skin = w.add("skins", {"name": asset.name, "joints": [bnode[b.name] for b in asset.bones], "skeleton": bnode[asset.bones[0].name], "inverseBindMatrices": w.acc(ibm)})
    pieces = [None] if asset.skinned else list(asset.layout); total = 0
    for piece in pieces:
        acc = {k: {a: [] for a in ("P", "N", "T", "uv", "uv0", "C", "J", "W", "F")} for k in keys}; nv = dict.fromkeys(keys, 0); tris = 0
        for n_, (ui, pl, M, L) in enumerate(insts):
            u = units[ui]; F = u["F"] if lod == 0 else lods[ui][lod - 1]
            if not pl.lod_min <= lod <= pl.lod_max or not len(F) or (piece and pl.bone != piece):
                continue
            k = draw_key(u); a = acc[k]; vs, inv = np.unique(F, return_inverse=True); F = inv.reshape(-1, 3); flip = np.linalg.det(M[:3, :3]) < 0
            T = u["T"][vs]; td = T[:, :3] @ M[:3, :3].T; td /= np.maximum(np.linalg.norm(td, axis=1, keepdims=True), 1e-20)
            if asset.skinned:
                J = np.zeros((len(vs), 4), "u1"); W = np.zeros((len(vs), 4)); J[:, 0] = bi[pl.bone]; W[:, 0] = 1
                if pl.blend:
                    y = xf.apply(L, u["P"][vs])[:, 1]; b2, y0, y1 = pl.blend; t = np.clip((y - y0) / (y1 - y0), 0, 1); t = t * t * (3 - 2 * t)
                    J[:, 1] = bi[b2]; W[:, 0] = 1 - t; W[:, 1] = t
                if pl.skin:
                    names, w0 = pl.skin(xf.apply(M, u["P"][vs])); o = np.argsort(-w0, 1)[:, :4]; w0 = np.take_along_axis(w0, o, 1); J[:] = 0; W[:] = 0
                    J[:, :o.shape[1]] = np.array([bi[b] for b in names], "u1")[o] * (w0 > 0); W[:, :o.shape[1]] = w0 / np.maximum(w0.sum(1, keepdims=True), 1e-9)
                a["J"].append(J); a["W"].append(W)
            a["P"].append(xf.apply(M, u["P"][vs])); a["N"].append(xform_dirs(M, u["N"][vs])); a["T"].append(np.concatenate([td, T[:, 3:] * (-1 if flip else 1)], 1))
            uv0 = u["uv0"][vs]
            if surface.uv_mode(u["mats"][0], pl.uv) in surface.METRIC:      # 同一个部件摆成几种大小：米制 UV 是按第一次摆放算的，这里换到这次的大小
                uv0 = uv0 * abs(np.linalg.det(M[:3, :3]) / np.linalg.det(u["M"][:3, :3])) ** (1 / 3)
            if surface.per_piece(u["mats"][0]):      # 每块料的花纹错开
                uv0 = uv0 + np.random.default_rng(n_ + 7919).uniform(0, 7, (u["piece"].max() + 1, 2))[u["piece"][vs]]
            a["C"].append(pl.color(xf.apply(L, u["P"][vs])) if pl.color else vertex_masks(u, M if asset.skinned else asset.layout[pl.bone][0] @ M, n_, pl.tone)[vs]); a["uv0"].append(uv0); a["uv"].append(u["uv"][vs]); a["F"].append((F[:, ::-1] if flip else F) + nv[k]); nv[k] += len(vs); tris += len(F)
        prims = []
        for k in keys:
            if not acc[k]["P"]:
                continue
            c = {n: np.concatenate(v) for n, v in acc[k].items() if v}
            at = {"POSITION": w.acc(c["P"].astype("<f4"), 34962, True), "NORMAL": w.snorm(c["N"], 34962), "TANGENT": w.snorm(c["T"], 34962), "TEXCOORD_0": w.acc(c["uv0"].astype("<f4"), 34962), "COLOR_0": w.acc(np.round(np.clip(c["C"], 0, 1) * 255).astype("u1"), 34962, normalized=True), "TEXCOORD_1": w.acc(np.round(np.clip(c["uv"], 0, 1) * 65535).astype("<u2"), 34962, normalized=True)}
            if asset.skinned:
                q = np.round(c["W"] * 255).astype(int); q[:, 0] += 255 - q.sum(1)
                at["JOINTS_0"] = w.acc(c["J"], 34962); at["WEIGHTS_0"] = w.acc(q.astype("u1"), 34962, normalized=True)
            prims.append({"attributes": at, "indices": w.acc(c["F"].reshape(-1).astype("<u2" if len(c["P"]) < 65535 else "<u4"), 34963), "material": mat[k]})
        if not prims:
            continue
        m = w.add("meshes", {"name": piece or asset.name, "primitives": prims})
        for i, X in enumerate([np.eye(4)] if asset.skinned else asset.layout[piece]):
            n = {"name": f"{piece}_{i}" if piece else f"{asset.name}_mesh", "mesh": m}; put_trs(n, X)
            if skin is not None:
                n["skin"] = skin
            w.js["nodes"][root]["children"].append(w.add("nodes", n)); total += tris
    if lod == 0:
        for name, (dur, fps, fn) in asset.clips.items():
            write_clip(w, asset, name, dur, fps, fn, bnode)
        rig = {"bones": [{"name": b.name, "parent": b.parent} for b in asset.bones], "sockets": {k: v[0] for k, v in asset.sockets.items()}, "clips": {k: v[0] for k, v in asset.clips.items()},
               "layout": {k: [np.round(m.T.reshape(-1), 6).tolist() for m in v] for k, v in asset.layout.items()}, **asset.rig_notes}
        (out / f"{asset.name}.rig.json").write_text(json.dumps({k: v for k, v in rig.items() if v}, ensure_ascii=False, indent=1), encoding="utf8")
    w.save(out / f"{asset.name}{f'.lod{lod}' if lod else ''}.glb")
    return total


def put_trs(n, L):
    if np.abs(L[:3, :3].T @ L[:3, :3] - np.eye(3)).max() > 1e-4 or np.linalg.det(L[:3, :3]) < 0:
        raise ValueError(f"节点 {n['name']} 带了缩放或镜像。花纹按米算，缩放请写进 Place.M，不要写在 layout、骨骼或挂点里")
    t = L[:3, 3]; q = xf.quat(L)
    if np.abs(t).max() > 1e-7:
        n["translation"] = [float(x) for x in t]
    if abs(abs(q[3]) - 1) > 1e-9:
        n["rotation"] = [float(x) for x in q]


def write_clip(w, asset, name, dur, fps, fn, bnode):
    n = int(round(dur * fps)) + 1; ts = np.linspace(0, dur, n); poses = [fn(t) for t in ts]
    ta = w.acc(ts.astype("<f4"), minmax=True); ch, sm = [], []
    bw = {b.name: b.M for b in asset.bones}
    for b in asset.bones:
        rest = np.linalg.inv(bw[b.parent]) @ b.M if b.parent else b.M
        L = [p.get(b.name, rest) for p in poses]; q = np.array([xf.quat(m) for m in L]); t = np.array([m[:3, 3] for m in L])
        for i in range(1, n):
            if q[i] @ q[i - 1] < 0:
                q[i] *= -1
        if np.abs(q - q[0]).max() > 1e-6 or 1 - abs(q[0] @ xf.quat(rest)) > 1e-8:
            sm.append({"input": ta, "output": w.snorm(q), "interpolation": "LINEAR"}); ch.append({"sampler": len(sm) - 1, "target": {"node": bnode[b.name], "path": "rotation"}})
        if np.abs(t - rest[:3, 3]).max() > 1e-6:
            sm.append({"input": ta, "output": w.acc(t.astype("<f4")), "interpolation": "LINEAR"}); ch.append({"sampler": len(sm) - 1, "target": {"node": bnode[b.name], "path": "translation"}})
    w.add("animations", {"name": name, "samplers": sm, "channels": ch})
