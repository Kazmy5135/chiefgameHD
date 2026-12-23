"""图片生成的白模加工出来的手（连胳膊一整块皮）：读数据、给关节、给权重。接雨的一只，老汽包左右各一只。
数据不进仓库，只在本机：环境变量或 paths.local.json 的 GEN_HANDS 指到那个文件夹。重出这两只怪需要它，缺了会报错停下；设 HAND_MADE_HANDS=1 才退回手工做的手。
数据都在腕局部的左手坐标里：手背 +X，指尖 -Y，拇指 +Z。来源和许可见 docs 里的说明。"""
import os

import numpy as np
from scipy.spatial import cKDTree

from pipeline.places import place

DATA = place("GEN_HANDS", ".cache/gen_hands")
HAND_MADE = os.environ.get("HAND_MADE_HANDS") == "1"      # 明说要旧手才退回
C_L = np.array([[0, 0, 1.0, 0], [0, -1, 0, 0], [1, 0, 0, 0], [0, 0, 0, 1]])      # 腕局部 -> 老汽包的手骨（+Y 指尖，+Z 手背）；右手再镜像
C_R = np.diag([-1.0, 1, 1, 1]) @ C_L


class Hand:
    """V、F、own、lV、lF、lUV 是高模、发红、低模；J[指][0–3] 是关节和指尖，指 0–3 是食指到小指、4 是拇指。
    W 的列：0 掌，1+3b+j 第 b 指第 j 节，16 前臂。"""

    def __init__(self, f):
        d = np.load(f); self.__dict__.update({k: d[k] for k in d.files}); self.tree = cKDTree(self.lV)

    def part(self, mat, i=0):
        """顶掉 Sculta 部件用：{"lo", "hi"}，高模的 uv 是发红遮罩。"""
        L = np.eye(4); k = f"gen_{self.name}"
        return {"lo": (k, i, [(mat, self.lV.astype(float), self.lF.astype(np.int64), self.lUV.astype(float))], L), "hi": (k, i, [(mat, self.hV.astype(float), self.hF.astype(np.int64), self.own[:, None] / 255.0)], L)}

    def nails(self, mat):
        L = np.eye(4); k = f"gen_nail_{self.name}"
        return [{"lo": (k, i, [(mat, self.nlV[i].astype(float), self.nlF.astype(np.int64), self.nlUV.astype(float))], L), "hi": (k, i, [(mat, self.nhV[i].astype(float), self.nhF.astype(np.int64), None)], L)} for i in range(5)]

    def weights(self, Q):
        return self.W[self.tree.query(Q)[1]].astype(float)


def load(name):
    """没有数据返回 None；真要重出（make）时由 require() 拦下来。"""
    f = DATA / f"{name}.npz"
    if not f.exists() or HAND_MADE:
        return None
    h = Hand(f); h.name = name; return h


def require(gen):
    """重出模型前先叫一次。缺数据默认报错停下，免得悄悄把旧手换回去。"""
    if gen or HAND_MADE:
        return
    raise SystemExit(f"没有生成手的数据：{DATA}。重出这只怪需要本机的数据文件（位置写在 paths.local.json 的 GEN_HANDS）。\n确实要退回手工做的手，先设环境变量 HAND_MADE_HANDS=1；那样出来的和正式成品不一样，不要拿去覆盖。")
