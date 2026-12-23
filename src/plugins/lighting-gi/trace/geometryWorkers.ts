import { buildGeometry, type BuiltGeometry } from './geometryBuild.ts';
import type { BuildRequest, BuildResponse } from './geometryWorker.ts';
import { geometryReady, type GeometryOptions, type SourceModel, type SourceNode } from './modelGeometry.ts';

/** 谁来给模型建底层树。 */
export type BuildGeometry = (model: SourceModel, options: GeometryOptions) => Promise<BuiltGeometry>;

/** 同时开几个 Worker。几何要复制一份过去，开多了占内存，也抢主线程的核。 */
const WORKERS = 3;

/** 网页里交给 Worker；Node 里（软件渲染、单元测试）没有 Worker，当场建。 */
export function createGeometryBuilder(): BuildGeometry {
  return typeof Worker === 'undefined' ? buildHere : new GeometryWorkers().build;
}

async function buildHere(model: SourceModel, options: GeometryOptions): Promise<BuiltGeometry> {
  await geometryReady;
  return buildGeometry(model, options);
}

interface Job {
  readonly resolve: (geometry: BuiltGeometry) => void;
  readonly reject: (error: Error) => void;
}

interface Lane {
  readonly worker: Worker;
  readonly jobs: Map<number, Job>;
}

/** 把建树放到主线程之外，载入时页面不卡。第一次用到才开 Worker。 */
class GeometryWorkers {
  private readonly lanes: Lane[] = [];
  private nextId = 0;

  readonly build: BuildGeometry = ({ name, nodes }, options) =>
    new Promise((resolve, reject) => {
      const lane = this.idlestLane();
      const id = this.nextId++;
      lane.jobs.set(id, { resolve, reject });
      const model = { name, nodes: nodes.map(slimNode) };
      lane.worker.postMessage({ id, model, options } satisfies BuildRequest);
    });

  private idlestLane(): Lane {
    const idlest = this.lanes.reduce<Lane | undefined>(
      (best, lane) => (best && best.jobs.size <= lane.jobs.size ? best : lane),
      undefined,
    );
    if (idlest && (idlest.jobs.size === 0 || this.lanes.length >= WORKERS)) return idlest;
    const lane = openLane();
    this.lanes.push(lane);
    return lane;
  }
}

function slimNode({ parent, translation, rotation, scale, skin, primitives }: SourceNode): SourceNode {
  return {
    parent,
    translation,
    rotation,
    scale,
    skin,
    primitives: primitives.map(({ positions, normals, indices, joints, weights, material }) => ({
      positions,
      normals,
      indices,
      joints,
      weights,
      material,
    })),
  };
}

function openLane(): Lane {
  const worker = new Worker(new URL('./geometryWorker.ts', import.meta.url), { type: 'module' });
  const jobs = new Map<number, Job>();
  worker.addEventListener('message', ({ data }: MessageEvent<BuildResponse>) => {
    const job = jobs.get(data.id)!;
    jobs.delete(data.id);
    if ('error' in data) job.reject(new Error(data.error));
    else job.resolve(data.geometry);
  });
  // 脚本本身没载入成功时不会有回信
  worker.addEventListener('error', ({ message }) => {
    for (const { reject } of jobs.values()) reject(new Error(`光追建树的 Worker 出错：${message}`));
    jobs.clear();
  });
  return { worker, jobs };
}
