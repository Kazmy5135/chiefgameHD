import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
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

/** 只记下管线布局的假设备。 */
function createRecorder(): { layoutOf(shader: string): readonly unknown[] } {
  const createPipelineLayout = vi.fn((desc: GPUPipelineLayoutDescriptor) => desc);
  const device = {
    createShaderModule: () => ({ getCompilationInfo: () => Promise.resolve({ messages: [] }) }),
    createBindGroupLayout: (desc: GPUBindGroupLayoutDescriptor) => desc,
    createRenderPipeline: () => ({}),
    createPipelineLayout,
  } as unknown as GPUDevice;
  const pipelines = new PipelineCache(device, new ShaderLibrary(device, sources));
  return {
    layoutOf: (path) => {
      pipelines.raster({ shader: { path } }, { color: ['rgba8unorm'], depth: undefined });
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
