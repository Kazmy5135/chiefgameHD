/** KTX2 容器里和我们有关的部分：BC7、可以有数组层和 mip、不再套压缩。读和写共用这份布局。 */
export const KTX2_IDENTIFIER = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
/** VK_FORMAT_BC7_UNORM_BLOCK */
export const VK_FORMAT_BC7_UNORM = 145;
export const KTX2_HEADER_BYTES = 80;
/** 每级 mip 在索引里占三个 u64：起点、长度、解压后长度。 */
export const KTX2_LEVEL_BYTES = 24;

export interface Bc7Image {
  readonly width: number;
  readonly height: number;
  readonly layers: number;
  /** 从最大一级起；每级里各层首尾相接。 */
  readonly levels: readonly Uint8Array<ArrayBuffer>[];
}

export function parseKtx2(file: ArrayBuffer, name: string): Bc7Image {
  const bytes = new Uint8Array(file);
  if (KTX2_IDENTIFIER.some((value, i) => bytes[i] !== value)) throw new Error(`${name} 不是 KTX2 文件`);
  const view = new DataView(file);
  const word = (index: number): number => view.getUint32(12 + index * 4, true);
  const [format, , width, height, , layers, , levelCount, supercompression] = Array.from(
    { length: 9 },
    (_, i) => word(i),
  );
  if (format !== VK_FORMAT_BC7_UNORM || supercompression !== 0) {
    throw new Error(`${name} 要用不再套压缩的 BC7 UNORM，现在格式是 ${format}、压缩是 ${supercompression}`);
  }
  const levels = Array.from({ length: levelCount }, (_, level) => {
    const entry = KTX2_HEADER_BYTES + level * KTX2_LEVEL_BYTES;
    return new Uint8Array(
      file,
      Number(view.getBigUint64(entry, true)),
      Number(view.getBigUint64(entry + 8, true)),
    );
  });
  return { width, height, layers: Math.max(1, layers), levels };
}
