"""接管子：从一个起点往前走，直一段、拐一下，自动摆好 lib_pipe.sculta 的积木。下划线开头，build.py 不把它当资产。

    p = Pipe(put, start, 0.32, "cu"); p.boss().go(1.0).bend(60).go(0.8).bend(75).go(8.0).mouth()

start 的局部 +Y 是管子走的方向，+X 是默认的拐弯方向。形体脚本里要有 <前缀>_run、<前缀>_bend_<度数>、<前缀>_collar……
"""
import numpy as np

from pipeline.xf import R, S, T

LEN, BEND = 3.5, 2.0                                 # 和 lib_pipe.sculta 的 PL、PR 一致，单位是管子半径


def sides(M):
    """只留侧面：两头的盖子藏在接头里。"""
    axis = M[:3, 1] / np.linalg.norm(M[:3, 1]); return lambda c, n: np.abs(n @ axis) < 0.8


def tidy(places):
    """贴图和拉伸都按每种部件的第一个算，所以把缩放最匀的排到前面。"""
    def skew(p):
        s = np.linalg.norm(p.M[:3, :3], axis=0); return s.max() / s.min()
    return sorted(places, key=lambda p: round(skew(p), 2))


class Pipe:
    def __init__(self, put, start, r, kind, **place):
        """put(部件名, 矩阵, **Place 的参数)。kind 是材质前缀，中途可以换。"""
        self.put, self.M, self.r, self.kind, self.runs = put, start, r, kind, 0
        self.fine = min(1.0, r / 0.3); self.place = dict(variant=round(r * 100), tex=self.fine) | place      # 粗细不同的各用一份贴图，细的占地小

    def _add(self, part, X=np.eye(4), scale=1.0, **k):
        M = self.M @ X @ S(self.r * scale); self.put(f"{self.kind}_{part}", M, **(self.place | k)); return M

    def go(self, length):
        """直走。每节长度尽量接近原样，隔一节转 135 度，看不出重复；要是 22.5 的倍数，低模 16 边的棱才对得上，不露缝。"""
        # 一节管到处用，不能带着某一处的黑影，所以单独一个遮蔽组；粗细不同的也分开，细撑管会插进粗管里
        n = max(1, round(length / (LEN * self.r))); one = length / n
        for i in range(n):
            M = self.M @ R("y", 135 * self.runs) @ S(self.r, one / LEN, self.r); self.runs += 1
            self.put(f"{self.kind}_run", M, keep=sides(M), **(self.place | {"group": f"run_{round(self.r * 100)}"})); self.M = self.M @ T(0, one, 0)
        return self

    def to(self, p):
        """转向 p 点，一直走到那儿。拐角小的地方外面套个管箍就行，不用弯头。"""
        o = self.M[:3, 3]; y = np.array(p, float) - o; n = np.linalg.norm(y); y /= n; x = np.cross(y, (0, 0, 1)) if abs(y[2]) < 0.9 else np.cross(y, (1, 0, 0)); x /= np.linalg.norm(x)
        self.M[:3, :3] = np.stack([x, y, np.cross(x, y)], 1); return self.go(n)

    def turn(self, deg):
        """原地转个身，改变下一个弯头拐的方向。"""
        self.M = self.M @ R("y", deg); return self

    def bend(self, deg, collars=True):
        if collars:
            self.collar()
        M = self.M @ S(self.r); self.put(f"{self.kind}_bend_{deg}", M, **self.place); a, q = np.radians(deg), BEND * self.r
        self.M = self.M @ T(q - q * np.cos(a), q * np.sin(a), 0) @ R("z", -deg)
        return self.collar() if collars else self

    def collar(self, kind=None):
        old, self.kind = self.kind, kind or self.kind; self._add("collar", tex=1.6 * self.fine); self.kind = old; return self

    def boss(self):
        self._add("boss", tex=1.6 * self.fine); return self

    def plate(self):
        """带垫板和螺栓的座，比 boss 大一圈。"""
        self._add("plate", tex=1.3 * self.fine); return self

    def fitting(self, part, **k):
        """摆一个别的件：法兰、阀、断口。"""
        self._add(part, **({"tex": 1.6 * self.fine} | k)); return self

    def mouth(self):
        self._add("mouth", tex=1.6 * self.fine); return self

    def swap(self, kind):
        """从这里起换一种材质。"""
        self.kind = kind; return self
