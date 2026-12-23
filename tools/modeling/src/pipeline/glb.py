"""最小的 GLB 读写。读只管 Sculta 的输出，写只管本管线要的东西。"""
import json
import struct

import numpy as np

CT = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def parse(path):
    b = open(path, "rb").read()
    n = struct.unpack_from("<I", b, 12)[0]
    js = json.loads(b[20:20 + n])
    return js, b[20 + n + 8:]


def accessor(js, bin_, i):
    a = js["accessors"][i]; v = js["bufferViews"][a["bufferView"]]
    off = v.get("byteOffset", 0) + a.get("byteOffset", 0); c = NC[a["type"]]; dt = np.dtype(CT[a["componentType"]])
    st = v.get("byteStride") or dt.itemsize * c
    raw = np.frombuffer(bin_, np.uint8, count=st * (a["count"] - 1) + dt.itemsize * c, offset=off)
    idx = np.arange(a["count"])[:, None] * st + np.arange(dt.itemsize * c)[None]
    r = raw[idx].reshape(-1).view(dt).reshape(a["count"], c)
    return np.maximum(r / np.iinfo(dt).max, -1.0) if a.get("normalized") else r


def node_matrix(n):
    from .xf import quat_mat
    if "matrix" in n:
        return np.array(n["matrix"], float).reshape(4, 4).T
    m = quat_mat(n.get("rotation", [0, 0, 0, 1])) @ np.diag(list(n.get("scale", [1, 1, 1])) + [1.0])
    m[:3, 3] = n.get("translation", [0, 0, 0])
    return m


def read_parts(path):
    """返回 (meshes, nodes)。meshes[i] = [(材质名, V, F, UV|None)]；nodes = [(名字, mesh 序号, 世界矩阵)]。"""
    js, b = parse(path)
    mats = [m.get("name", "?") for m in js.get("materials", [])]
    meshes = []
    for m in js["meshes"]:
        prims = []
        for p in m["primitives"]:
            at = p["attributes"]
            uv = accessor(js, b, at["TEXCOORD_0"]).astype(np.float64) if "TEXCOORD_0" in at else None
            prims.append((mats[p["material"]] if "material" in p else "?", accessor(js, b, at["POSITION"]).astype(np.float64),
                          accessor(js, b, p["indices"]).reshape(-1, 3).astype(np.int64), uv))
        meshes.append(prims)
    nodes = []

    def walk(i, M):
        n = js["nodes"][i]; W = M @ node_matrix(n)
        if "mesh" in n:
            nodes.append((n.get("name", f"node{i}"), n["mesh"], W))
        for c in n.get("children", []):
            walk(c, W)
    for r in js["scenes"][js.get("scene", 0)]["nodes"]:
        walk(r, np.eye(4))
    return meshes, nodes


class Writer:
    def __init__(self, generator):
        self.js = {"asset": {"version": "2.0", "generator": generator}, "scene": 0, "scenes": [{"nodes": []}],
                   "nodes": [], "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"], "meshes": [], "materials": [], "accessors": [], "bufferViews": [], "buffers": [{}]}
        self.bin = bytearray()

    def view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        v = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": len(data)}
        if target:
            v["target"] = target
        self.bin += data
        self.js["bufferViews"].append(v)
        return len(self.js["bufferViews"]) - 1

    def acc(self, arr, target=None, minmax=False, normalized=False):
        arr = np.ascontiguousarray(arr); one = arr.ndim == 1; c = 1 if one else arr.shape[1]
        ct = {"f4": 5126, "u4": 5125, "i2": 5122, "u2": 5123, "u1": 5121}[arr.dtype.str[1:]]
        a = {"bufferView": self.view(arr.tobytes(), target), "componentType": ct, "count": len(arr),
             "type": {1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4", 16: "MAT4"}[c]}
        if normalized:
            a["normalized"] = True
        if minmax:
            f = arr.reshape(len(arr), c)
            a["min"] = f.min(0).tolist(); a["max"] = f.max(0).tolist()
        self.js["accessors"].append(a)
        return len(self.js["accessors"]) - 1

    def snorm(self, arr, target=None):
        """法线、切线存成 16 位；三分量的补到 8 字节对齐。"""
        n, c = arr.shape; q = np.zeros((n, 4), "<i2"); q[:, :c] = np.round(np.clip(arr, -1, 1) * 32767); v = self.view(q.tobytes(), target)
        self.js["bufferViews"][v]["byteStride"] = 8; self.js["accessors"].append({"bufferView": v, "componentType": 5122, "normalized": True, "count": n, "type": f"VEC{c}"})
        return len(self.js["accessors"]) - 1

    def add(self, key, obj):
        self.js.setdefault(key, []).append(obj)
        return len(self.js[key]) - 1

    def image(self, data, name, mime):
        i = self.add("images", {"bufferView": self.view(data), "mimeType": mime, "name": name})
        if not self.js.get("samplers"):
            self.add("samplers", {"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497})
        return self.add("textures", {"source": i, "sampler": 0, "name": name})

    def save(self, path):
        while len(self.bin) % 4:
            self.bin.append(0)
        self.js["buffers"][0]["byteLength"] = len(self.bin)
        j = json.dumps({k: v for k, v in self.js.items() if v != []}, separators=(",", ":"), ensure_ascii=False).encode()
        j += b" " * (-len(j) % 4)
        with open(path, "wb") as f:
            f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(j) + len(self.bin)))
            f.write(struct.pack("<I4s", len(j), b"JSON") + j + struct.pack("<I4s", len(self.bin), b"BIN\0") + self.bin)
