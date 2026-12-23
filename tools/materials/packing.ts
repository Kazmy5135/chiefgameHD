import type { Field } from './field.ts';

/** 坡度取这个分位数当满量程：极少数更陡的点截断，换来其余部分的精度。 */
const SLOPE_PERCENTILE = 0.995;
/** 高度两头各截掉这么多，深裂缝才不会把其余部分挤到一小段里。 */
const HEIGHT_CLIP = 0.01;

/** 8 位 RGBA，逐行存放。 */
export interface PackedTexture {
  readonly size: number;
  readonly pixels: Uint8Array;
}

/**
 * 起伏贴图。RG 是坡度，B 是高度，A 是坡度平方的一半。
 * 生成 mip 时四个通道一起求平均，A 减去平均坡度的平方就是「缩小后看不见的那部分起伏」，
 * 着色器把它加回粗糙度，远处的高光才不会闪（CLEAN mapping）。
 * 坡度按满量程归一，材质的 reliefStrength = 1 时最陡处约 45°。
 */
export function packRelief(height: Field): PackedTexture {
  const { size } = height;
  const flat = height.normalized();
  const low = percentile(flat.data, HEIGHT_CLIP);
  const high = percentile(flat.data, 1 - HEIGHT_CLIP);
  const slopes = new Float32Array(size * size * 2);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = (y * size + x) * 2;
      slopes[index] = (flat.at(x + 1, y) - flat.at(x - 1, y)) / 2;
      slopes[index + 1] = (flat.at(x, y + 1) - flat.at(x, y - 1)) / 2;
    }
  }
  const fullScale = percentile(slopes.map(Math.abs), SLOPE_PERCENTILE) || 1;
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const su = clampSigned(slopes[i * 2]! / fullScale);
    const sv = clampSigned(slopes[i * 2 + 1]! / fullScale);
    pixels[i * 4] = signedToByte(su);
    pixels[i * 4 + 1] = signedToByte(sv);
    pixels[i * 4 + 2] = toByte((flat.data[i]! - low) / (high - low || 1));
    pixels[i * 4 + 3] = toByte((su * su + sv * sv) / 2);
  }
  return { size, pixels };
}

/** 四个互不相干的 0–1 图案放进一张图。 */
export function packMasks(channels: readonly [Field, Field, Field, Field]): PackedTexture {
  const { size } = channels[0];
  const pixels = new Uint8Array(size * size * 4);
  channels.forEach((channel, offset) => {
    if (channel.size !== size) throw new Error('打包进同一张图的通道大小必须一样');
    channel.data.forEach((value, i) => (pixels[i * 4 + offset] = toByte(value)));
  });
  return { size, pixels };
}

function percentile(values: Float32Array, fraction: number): number {
  return values.toSorted()[Math.floor((values.length - 1) * fraction)]!;
}

function clampSigned(value: number): number {
  return Math.min(1, Math.max(-1, value));
}

/** 0 正好落在 128，平的地方不带偏。 */
function signedToByte(value: number): number {
  return Math.round(value * 127) + 128;
}

function toByte(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 255);
}
