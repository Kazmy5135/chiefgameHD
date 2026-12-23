import { RecordLayout } from '../effects/gpuRecord.ts';

/** 对应 shaders/lib/emitter.wgsl 的 `struct Emitter`：一个发射器的一层，在某一步的状态。 */
export const emitterLayout = new RecordLayout('Emitter', {
  axisX: 'vec3f',
  layer: 'u32',
  axisY: 'vec3f',
  seed: 'u32',
  axisZ: 'vec3f',
  capacity: 'u32',
  position: 'vec3f',
  spawnFirst: 'u32',
  previousPosition: 'vec3f',
  spawnCount: 'u32',
  velocity: 'vec3f',
  vigor: 'f32',
  isActive: 'u32',
});

/** 对应 `struct Block`：这一组 64 个槽归哪个发射器。 */
export const blockLayout = new RecordLayout('Block', {
  emitter: 'u32',
  /** 在全局粒子数组里的起点。 */
  firstSlot: 'u32',
  /** 在这个发射器自己的槽里的起点。 */
  firstLane: 'u32',
});
