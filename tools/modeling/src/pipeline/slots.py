"""全机排队：几个人同时建模时，烘焙最多 2 个、Sculta 求值最多 4 个一起跑。
用操作系统的文件锁，进程退出或崩掉会自动放开，不会留下死锁。"""
import msvcrt
import time
from contextlib import contextmanager
from pathlib import Path

LOCKS = Path(__file__).resolve().parents[2] / ".cache" / "locks"
LIMIT = {"bake": 2, "sculta": 4}


def _try(name):
    for i in range(LIMIT[name]):
        f = open(LOCKS / f"{name}_{i}", "a+b")
        try:
            f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1); return f
        except OSError:
            f.close()
    return None


@contextmanager
def slot(name):
    LOCKS.mkdir(parents=True, exist_ok=True); t = time.time(); told = False
    while not (f := _try(name)):
        if not told and time.time() - t > 5:
            print(f"  排队等{name}……别人正在用", flush=True); told = True
        time.sleep(0.25)
    try:
        yield
    finally:
        f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1); f.close()
