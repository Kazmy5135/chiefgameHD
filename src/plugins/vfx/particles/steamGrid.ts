import type { FrameContext, RenderGraph } from '#engine';

/** 米。比单个汽团小一些，又大到走几步就能穿过一根汽柱。 */
const CELL_SIZE = 0.4;
const CELLS = [96, 40, 96] as const;
/** 网格中心放在相机前方多远。 */
const FOCUS_DISTANCE = 12;

/** 粒子汽的浓度网格，跟着相机走，按整格移动，静止的汽不会因为镜头动而闪。 */
export class SteamGrid {
  /** 定点累加的浓度，每帧由 resolve 读走并清零。 */
  readonly cells: GPUBuffer;

  constructor(device: GPUDevice) {
    this.cells = device.createBuffer({
      label: 'vfx.steamCells',
      size: CELLS[0] * CELLS[1] * CELLS[2] * 8,
      usage: GPUBufferUsage.STORAGE,
    });
  }

  /** 定下这一帧的位置。在撒浓度之前调用。 */
  place(graph: RenderGraph, { view }: FrameContext): void {
    const forward = [-view.view[2], -view.view[6], -view.view[10]];
    const origin = CELLS.map((count, axis) => {
      const center = view.position[axis] + forward[axis] * FOCUS_DISTANCE;
      return (Math.round(center / CELL_SIZE) - count / 2) * CELL_SIZE;
    });
    graph.shared.steamGrid = { origin, cellSize: CELL_SIZE, size: CELLS };
  }

  /** 把累加结果变成贴图 steamDensity。 */
  resolve(graph: RenderGraph): void {
    const steamDensity = graph.texture('vfx.steamDensity', {
      format: 'rg16float',
      size: [CELLS[0], CELLS[1]],
      layers: CELLS[2],
      dimension: '3d',
    });
    graph.compute({
      name: 'vfx.steamResolve',
      shader: { path: 'plugins/vfx/shaders/steam_resolve.wgsl' },
      bindings: { cells: this.cells, output: steamDensity },
      dispatch: { over: steamDensity },
    });
    graph.shared.steamDensity = steamDensity;
  }
}
