"""4x4 变换小工具（列向量约定，M @ p），以及一套腿和胳膊的骨骼摆放。"""
import numpy as np


def T(x, y, z):
    m = np.eye(4); m[:3, 3] = x, y, z
    return m


def S(x, y=None, z=None):
    y = x if y is None else y; z = x if z is None else z
    return np.diag([x, y, z, 1.0]).astype(float)


def R(axis, deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    m = np.eye(4)
    i, j = {"x": (1, 2), "y": (2, 0), "z": (0, 1)}[axis]
    m[i, i] = c; m[j, j] = c; m[i, j] = -s; m[j, i] = s
    return m


def bone_frame(origin, tip, dorsal=(0, 1, 0)):
    """骨骼局部坐标：+Y 从本关节指向下一关节，+Z 朝背侧，+X 是铰链轴。"""
    o = np.asarray(origin, float); y = np.asarray(tip, float) - o
    y /= np.linalg.norm(y)
    z = np.asarray(dorsal, float); z = z - y * (z @ y)
    if np.linalg.norm(z) < 1e-4:
        z = np.array([0, 0, 1.0]) - y * y[2]
    z /= np.linalg.norm(z)
    m = np.eye(4); m[:3, 0] = np.cross(y, z); m[:3, 1] = y; m[:3, 2] = z; m[:3, 3] = o
    return m


def quat(m):
    """旋转矩阵转四元数 xyzw。"""
    m = m[:3, :3]; t = np.trace(m)
    if t > 0:
        s = np.sqrt(t + 1) * 2
        q = [(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, s / 4]
    else:
        i = int(np.argmax(np.diag(m))); j, k = (i + 1) % 3, (i + 2) % 3
        s = np.sqrt(max(1e-12, 1 + m[i, i] - m[j, j] - m[k, k])) * 2
        q = [0, 0, 0, (m[k, j] - m[j, k]) / s]
        q[i] = s / 4; q[j] = (m[j, i] + m[i, j]) / s; q[k] = (m[k, i] + m[i, k]) / s
    q = np.array(q)
    return q / np.linalg.norm(q)


def quat_mat(q):
    x, y, z, w = q; m = np.eye(4)
    m[:3, :3] = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                 [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                 [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]
    return m


def apply(m, p):
    return p @ m[:3, :3].T + m[:3, 3]
