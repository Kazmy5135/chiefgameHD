import { buildGeometry, type BuiltGeometry } from './geometryBuild.ts';
import { geometryReady, type GeometryOptions, type SourceModel } from './modelGeometry.ts';

export interface BuildRequest {
  readonly id: number;
  readonly model: SourceModel;
  readonly options: GeometryOptions;
}

export type BuildResponse =
  { readonly id: number; readonly geometry: BuiltGeometry } | { readonly id: number; readonly error: string };

/** Worker 入口：收一个模型，还一份建好的底层树。 */
addEventListener('message', ({ data }: MessageEvent<BuildRequest>) => void answer(data));

async function answer({ id, model, options }: BuildRequest): Promise<void> {
  await geometryReady;
  try {
    const geometry = buildGeometry(model, options);
    const transfer = geometry.parts.flatMap(({ nodes, triangles }) => [nodes.buffer, triangles.buffer]);
    respond({ id, geometry }, transfer);
  } catch (error) {
    respond({ id, error: `给模型 ${model.name} 建光追树失败：${String(error)}` }, []);
  }
}

function respond(response: BuildResponse, transfer: Transferable[]): void {
  postMessage(response, { transfer });
}
