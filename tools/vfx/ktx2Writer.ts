import {
  KTX2_HEADER_BYTES,
  KTX2_IDENTIFIER,
  KTX2_LEVEL_BYTES,
  VK_FORMAT_BC7_UNORM,
  type Bc7Image,
} from '../../src/plugins/vfx/textures/ktx2.ts';

/**
 * 数据格式描述（KTX2 规定必须有）：BC7、BT.709、线性、不预乘。
 * 依次是总长、描述块头（版本 2，长 40）、颜色模型、4×4 的块、每块 16 字节、一个 128 位的样本。
 */
const DATA_FORMAT = [
  44,
  0,
  2 | (40 << 16),
  134 | (1 << 8) | (1 << 16),
  3 | (3 << 8),
  16,
  0,
  127 << 16,
  0,
  0,
  0xffffffff,
];

export function writeKtx2({ width, height, layers, levels }: Bc7Image): Uint8Array {
  const indexEnd = KTX2_HEADER_BYTES + levels.length * KTX2_LEVEL_BYTES;
  const dataStart = Math.ceil((indexEnd + DATA_FORMAT.length * 4) / 16) * 16;
  const total = levels.reduce((sum, level) => sum + level.byteLength, dataStart);
  const file = new Uint8Array(total);
  const view = new DataView(file.buffer);
  file.set(KTX2_IDENTIFIER);
  const header = [VK_FORMAT_BC7_UNORM, 1, width, height, 0, layers, 1, levels.length, 0];
  [...header, indexEnd, DATA_FORMAT.length * 4].forEach((value, i) =>
    view.setUint32(12 + i * 4, value, true),
  );
  DATA_FORMAT.forEach((value, i) => view.setUint32(indexEnd + i * 4, value, true));

  // 规范要求小的 mip 排在前面，边下边看时先有模糊的
  let offset = dataStart;
  for (let level = levels.length - 1; level >= 0; level--) {
    const data = levels[level];
    [offset, data.byteLength, data.byteLength].forEach((value, i) =>
      view.setBigUint64(KTX2_HEADER_BYTES + level * KTX2_LEVEL_BYTES + i * 8, BigInt(value), true),
    );
    file.set(data, offset);
    offset += data.byteLength;
  }
  return file;
}
