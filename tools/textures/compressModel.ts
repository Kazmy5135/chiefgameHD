import { NodeIO, type Document, type Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { isKtx2 } from '../../src/engine/assets/ktx2.ts';
import type { TextureCompressor } from './compressor.ts';
import { writeKtx2 } from './ktx2Writer.ts';
import type { TextureKind } from './mips.ts';

/**
 * 把 GLB 里内嵌的贴图换成压缩的，网格和动画不动。返回换了几张。
 * 借用 KHR_texture_basisu 来放 KTX2，里面是 BC7 / BC5，只有本引擎能读。
 */
export async function compressModel(
  file: string,
  output: string,
  compressor: TextureCompressor,
  maxSize: number,
): Promise<number> {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  const document = await io.read(file);
  let count = 0;
  for (const [texture, kind] of texturesOf(document)) {
    const image = texture.getImage();
    if (!image || isKtx2(image)) continue;
    texture.setImage(writeKtx2(await compressor.compress(image, kind, maxSize))).setMimeType('image/ktx2');
    count++;
  }
  if (count > 0) document.createExtension(KHRTextureBasisu).setRequired(true);
  await io.write(output, document);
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
