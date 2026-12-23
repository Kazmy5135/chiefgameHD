/** WebGPU 设备。必需能力缺一不可，可选能力用 `gpu.has()` 判断。 */
const REQUIRED_FEATURES: readonly GPUFeatureName[] = [
  'texture-formats-tier1',
  'float32-filterable',
  'indirect-first-instance',
  'texture-compression-bc',
];
const OPTIONAL_FEATURES: readonly GPUFeatureName[] = ['timestamp-query', 'shader-f16', 'subgroups'];

/** 默认上限不够用的几项，按适配器能给的开。 */
const RAISED_LIMITS = [
  'maxColorAttachmentBytesPerSample',
  'maxStorageBuffersPerShaderStage',
  'maxStorageTexturesPerShaderStage',
  'maxSampledTexturesPerShaderStage',
  'maxStorageBufferBindingSize',
  'maxBufferSize',
  'maxComputeInvocationsPerWorkgroup',
  'maxComputeWorkgroupSizeX',
  'maxComputeWorkgroupSizeY',
  'maxComputeWorkgroupStorageSize',
] as const satisfies readonly (keyof GPUSupportedLimits)[];

export interface Gpu {
  readonly device: GPUDevice;
  readonly adapter: GPUAdapterInfo;
  /** 画布的首选格式。 */
  readonly canvasFormat: GPUTextureFormat;
  /** 运行中出现过的校验错误；冒烟测试要求它为空。 */
  readonly errors: readonly string[];
  /** 显卡驱动重置、显存用光时完成，给出原因；之后什么都画不出来了。 */
  readonly lost: Promise<string>;
  has(feature: GPUFeatureName): boolean;
}

export async function createGpu(): Promise<Gpu> {
  if (!('gpu' in navigator)) throw new Error('浏览器不支持 WebGPU，请用桌面版 Chrome 或 Edge');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('没有找到可用的显卡');

  const missing = REQUIRED_FEATURES.filter((feature) => !adapter.features.has(feature));
  if (missing.length > 0) throw new Error(`这块显卡缺少必需的能力：${missing.join('、')}`);

  const device = await adapter.requestDevice({
    requiredFeatures: [...REQUIRED_FEATURES, ...OPTIONAL_FEATURES.filter((f) => adapter.features.has(f))],
    requiredLimits: Object.fromEntries(RAISED_LIMITS.map((name) => [name, adapter.limits[name]])),
  });

  const errors: string[] = [];
  device.addEventListener('uncapturederror', ({ error }) => {
    // 同一个错误每帧都会来一次，只记一次
    if (errors.includes(error.message)) return;
    errors.push(error.message);
    console.error('[gpu]', error.message);
  });
  const lost = device.lost.then(({ message }) => `显卡停止响应了：${message}`);
  void lost.then((reason) => errors.push(reason));

  return {
    device,
    adapter: adapter.info,
    canvasFormat: navigator.gpu.getPreferredCanvasFormat(),
    errors,
    lost,
    has: (feature) => device.features.has(feature),
  };
}
