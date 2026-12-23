import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, type Mock, vi } from 'vitest';
import { PipelineCache } from '../src/engine/gpu/pipelineCache.ts';
import { ShaderLibrary } from '../src/engine/gpu/shaderLibrary.ts';

const SOURCE = join(import.meta.dirname, '../src');

const sources = new Map(
  readdirSync(join(SOURCE, 'engine'), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.wgsl'))
    .map((file) => {
      const path = `engine/${file.replaceAll('\\', '/')}`;
      return [path, readFileSync(join(SOURCE, path), 'utf8')];
    }),
);

const MIP = { shader: { path: 'engine/render/materials/shaders/mip.wgsl' } };
const TARGETS = { color: ['rgba8unorm' as const], depth: undefined };

/** 只记下管线怎么建的假设备。 */
function createRecorder(): {
  pipelines: PipelineCache;
  createRenderPipeline: Mock;
  createRenderPipelineAsync: Mock;
  layoutOf(shader: string): readonly unknown[];
} {
  const createPipelineLayout = vi.fn((desc: GPUPipelineLayoutDescriptor) => desc);
  const createRenderPipeline = vi.fn(() => ({}));
  const createRenderPipelineAsync = vi.fn(() => Promise.resolve({}));
  const device = {
    createShaderModule: () => ({ getCompilationInfo: () => Promise.resolve({ messages: [] }) }),
    createBindGroupLayout: (desc: GPUBindGroupLayoutDescriptor) => desc,
    createRenderPipeline,
    createRenderPipelineAsync,
    createPipelineLayout,
  } as unknown as GPUDevice;
  const pipelines = new PipelineCache(device, new ShaderLibrary(device, sources));
  return {
    pipelines,
    createRenderPipeline,
    createRenderPipelineAsync,
    layoutOf: (path) => {
      pipelines.raster({ shader: { path } }, TARGETS);
      return [...createPipelineLayout.mock.lastCall![0].bindGroupLayouts];
    },
  };
}

it('加载时生成 mip 的管线不要求 frame 组', () => {
  const [frame, pass] = createRecorder().layoutOf('engine/render/materials/shaders/mip.wgsl');
  expect(frame).toBeNull();
  expect(pass).not.toBeNull();
});

it('用到 frame 的管线照旧要求 frame 组', () => {
  const [frame] = createRecorder().layoutOf('engine/render/shaders/tonemap.wgsl');
  expect(frame).not.toBeNull();
});

it('后台编好的管线，画的时候直接用，不再当场编', async () => {
  const { pipelines, createRenderPipeline, createRenderPipelineAsync } = createRecorder();
  await Promise.all([pipelines.prepareRaster(MIP, TARGETS), pipelines.prepareRaster(MIP, TARGETS)]);
  await pipelines.prepareRaster(MIP, TARGETS);
  pipelines.raster(MIP, TARGETS);
  expect(createRenderPipelineAsync).toHaveBeenCalledTimes(1);
  expect(createRenderPipeline).not.toHaveBeenCalled();
});

it('描述对象不同、内容相同，用同一条管线；画到别的格式上就另编一条', () => {
  const { pipelines, createRenderPipeline } = createRecorder();
  pipelines.raster(MIP, TARGETS);
  pipelines.raster({ ...MIP }, TARGETS);
  expect(createRenderPipeline).toHaveBeenCalledTimes(1);
  pipelines.raster(MIP, { ...TARGETS, color: ['rgba16float'] });
  expect(createRenderPipeline).toHaveBeenCalledTimes(2);
});

it('同一个 pass 只彩排一次', async () => {
  const { pipelines } = createRecorder();
  const collect = vi.fn(() => Promise.resolve());
  await pipelines.rehearse('gbuffer', collect);
  await pipelines.rehearse('gbuffer', collect);
  expect(collect).toHaveBeenCalledTimes(1);
});
