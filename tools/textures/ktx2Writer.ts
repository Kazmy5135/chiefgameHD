import { deflateSync } from 'node:zlib';
import {
  KTX2_HEADER_BYTES,
  KTX2_IDENTIFIER,
  KTX2_LEVEL_BYTES,
  KTX2_SUPERCOMPRESSION,
  VK_FORMATS,
  type CompressedFormat,
  type CompressedImage,
} from '../../src/engine/assets/ktx2.ts';

const MODEL_BC5 = 132;
const MODEL_BC7 = 134;
const TRANSFER_LINEAR = 1;
const TRANSFER_SRGB = 2;

/** 数据格式描述（KTX2 规定必须有）：BT.709、不预乘、4×4 的块、每块 16 字节，后面是各个样本。 */
function describeFormat(format: CompressedFormat): number[] {
  const isBc5 = format === 'bc5-rg-unorm';
  const model = isBc5 ? MODEL_BC5 : MODEL_BC7;
  const transfer = format.endsWith('-srgb') ? TRANSFER_SRGB : TRANSFER_LINEAR;
  // BC5 是两个 64 位的样本（红、绿），BC7 是一个 128 位的
  const samples = isBc5 ? [63 << 16, 64 | (63 << 16) | (1 << 24)] : [127 << 16];
  const blockBytes = 24 + samples.length * 16;
  const header = [
    blockBytes + 4,
    0,
    2 | (blockBytes << 16),
    model | (1 << 8) | (transfer << 16),
    3 | (3 << 8),
    16,
    0,
  ];
  return [...header, ...samples.flatMap((sample) => [sample, 0, 0, 0xffffffff])];
}

/** 每级 mip 各套一层 zlib。 */
export function writeKtx2({ format, width, height, layers, levels }: CompressedImage): Uint8Array {
  const dataFormat = describeFormat(format);
  const indexEnd = KTX2_HEADER_BYTES + levels.length * KTX2_LEVEL_BYTES;
  const dataStart = Math.ceil((indexEnd + dataFormat.length * 4) / 16) * 16;
  const packed = levels.map((level) => deflateSync(level, { level: 9 }));
  const total = packed.reduce((sum, level) => sum + level.byteLength, dataStart);
  const file = new Uint8Array(total);
  const view = new DataView(file.buffer);
  file.set(KTX2_IDENTIFIER);
  const header = [
    VK_FORMATS[format],
    1,
    width,
    height,
    0,
    layers,
    1,
    levels.length,
    KTX2_SUPERCOMPRESSION.zlib,
  ];
  [...header, indexEnd, dataFormat.length * 4].forEach((value, i) => view.setUint32(12 + i * 4, value, true));
  dataFormat.forEach((value, i) => view.setUint32(indexEnd + i * 4, value, true));

  // 规范要求小的 mip 排在前面，边下边看时先有模糊的
  let offset = dataStart;
  for (let level = levels.length - 1; level >= 0; level--) {
    const data = packed[level];
    [offset, data.byteLength, levels[level].byteLength].forEach((value, i) =>
      view.setBigUint64(KTX2_HEADER_BYTES + level * KTX2_LEVEL_BYTES + i * 8, BigInt(value), true),
    );
    file.set(data, offset);
    offset += data.byteLength;
  }
  return file;
}
