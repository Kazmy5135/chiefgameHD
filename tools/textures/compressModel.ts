import type { Document, Texture } from '@gltf-transform/core';
import { KHRTextureBasisu } from '@gltf-transform/extensions';
import { isKtx2 } from '../../src/engine/assets/ktx2.ts';
import { createGltfIO } from '../lib/gltf.ts';
import type { TextureCompressor } from './compressor.ts';
import { writeKtx2 } from './ktx2Writer.ts';
import type { TextureKind } from './mips.ts';

/** 把 GLB 里内嵌的贴图换成压缩的，网格和动画不动。返回换了几张。 */
export async function compressModel(
  file: string,
  output: string,
  compressor: TextureCompressor,
  maxSize: number,
): Promise<number> {
  const io = await createGltfIO();
  const document = await io.read(file);
  const count = await compressTextures(document, compressor, maxSize);
  await io.write(output, document);
  return count;
}

/** 借用 KHR_texture_basisu 来放 KTX2，里面是 BC7 / BC5，只有本引擎能读。返回换了几张。 */
export async function compressTextures(
  document: Document,
  compressor: TextureCompressor,
  maxSize: number,
): Promise<number> {
  let count = 0;
  for (const [texture, kind] of texturesOf(document)) {
    const image = texture.getImage();
    if (!image || isKtx2(image)) continue;
    texture.setImage(writeKtx2(await compressor.compress(image, kind, maxSize))).setMimeType('image/ktx2');
    count++;
  }
  if (count > 0) document.createExtension(KHRTextureBasisu).setRequired(true);
  return count;
}

/** 贴图是颜色还是数据，由它接在材质的哪个槽上决定。 */
function texturesOf(document: Document): Map<Texture, TextureKind> {
  const kinds = new Map<Texture, TextureKind>();
  const add = (texture: Texture | null, kind: TextureKind): void => {
    if (texture) kinds.set(texture, kind);
  };
  for (const material of document.getRoot().listMaterials()) {
    add(material.getBaseColorTexture(), 'color');
    add(material.getEmissiveTexture(), 'color');
    add(material.getNormalTexture(), 'normal');
    add(material.getMetallicRoughnessTexture(), 'data');
    add(material.getOcclusionTexture(), 'data');
  }
  return kinds;
}
