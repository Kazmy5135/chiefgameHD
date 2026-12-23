/**
 * KTX2 容器里和我们有关的部分：BC7 和 BC5，可以有数组层和 mip，不再套压缩。
 * 读和写（tools/textures/ktx2Writer.ts）共用这份布局。
 */
export const KTX2_IDENTIFIER = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
export const KTX2_HEADER_BYTES = 80;
/** 每级 mip 在索引里占三个 u64：起点、长度、解压后长度。 */
export const KTX2_LEVEL_BYTES = 24;
/** BC5 和 BC7 都是每 4×4 像素 16 字节。 */
export const BLOCK_BYTES = 16;

export type CompressedFormat = 'bc5-rg-unorm' | 'bc7-rgba-unorm' | 'bc7-rgba-unorm-srgb';

/** 对应的 VkFormat 编号。 */
export const VK_FORMATS: Readonly<Record<CompressedFormat, number>> = {
  'bc5-rg-unorm': 141,
  'bc7-rgba-unorm': 145,
  'bc7-rgba-unorm-srgb': 146,
};

export interface CompressedImage {
  readonly format: CompressedFormat;
  readonly width: number;
  readonly height: number;
  readonly layers: number;
  /** 从最大一级起；每级里各层首尾相接。 */
  readonly levels: readonly Uint8Array<ArrayBuffer>[];
}

export function isKtx2(bytes: Uint8Array): boolean {
  return KTX2_IDENTIFIER.every((value, i) => bytes[i] === value);
}

export function parseKtx2(file: ArrayBuffer, name: string): CompressedImage {
  if (!isKtx2(new Uint8Array(file))) throw new Error(`${name} 不是 KTX2 文件`);
  const view = new DataView(file);
  const word = (index: number): number => view.getUint32(12 + index * 4, true);
  const [vkFormat, , width, height, , layers, , levelCount, supercompression] = Array.from(
    { length: 9 },
    (_, i) => word(i),
  );
  const format = (Object.keys(VK_FORMATS) as CompressedFormat[]).find((key) => VK_FORMATS[key] === vkFormat);
  if (!format || supercompression !== 0) {
    throw new Error(
      `${name} 要用不再套压缩的 BC5 或 BC7，现在 VkFormat 是 ${vkFormat}、套了 ${supercompression}`,
    );
  }
  if (width % 4 !== 0 || height % 4 !== 0) throw new Error(`${name} 的宽高要是 4 的倍数：${width}×${height}`);
  const levels = Array.from({ length: levelCount }, (_, level) => {
    const entry = KTX2_HEADER_BYTES + level * KTX2_LEVEL_BYTES;
    const [offset, length] = [view.getBigUint64(entry, true), view.getBigUint64(entry + 8, true)];
    return new Uint8Array(file, Number(offset), Number(length));
  });
  return { format, width, height, layers: Math.max(1, layers), levels };
}
