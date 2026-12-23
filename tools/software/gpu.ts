import { create, globals } from 'webgpu';
import { createGpu, type Gpu } from '../../src/engine/index.ts';
import { installImageDecoding } from './images.ts';

/** Windows 自带的软件渲染器：在处理器上跑，不碰显卡。 */
const SOFTWARE_ADAPTER = ['backend=d3d12', 'adapter=Microsoft Basic Render Driver'];

/** 在 Node 里建一个软件 WebGPU 设备，引擎的代码原样能用。一个进程只调一次。 */
export async function createSoftwareGpu(): Promise<Gpu> {
  Object.assign(globalThis, globals);
  // 挂在全局上就一直有人引用；被回收的话后面的调用会让整个进程崩掉
  const gpu = create(SOFTWARE_ADAPTER);
  Object.defineProperty(gpu, 'getPreferredCanvasFormat', { value: () => 'rgba8unorm' });
  Object.defineProperty(navigator, 'gpu', { value: gpu });
  const software = await createGpu();
  if (!software.adapter.isFallbackAdapter)
    throw new Error(`要的是软件适配器，拿到的却是 ${software.adapter.description}`);
  installImageDecoding(software.device);
  return software;
}
