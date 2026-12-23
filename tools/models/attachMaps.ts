import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Document, Texture } from '@gltf-transform/core';

/** 图集 UV 是第二套。 */
const ATLAS_TEXCOORD = 1;

/**
 * GLB 里没嵌烘焙贴图的材质，用旁边的 `<资产>_<图集>_normal.png` 和 `_mask.png` 补上。
 * 图集名取材质名 `#` 后面那段；没有 `#` 时文件叫 `<资产>_normal.png`。没有文件就不带，返回这些材质的名字。
 */
export async function attachMaps(document: Document, directory: string, name: string): Promise<string[]> {
  const loaded = new Map<string, Promise<Texture | undefined>>();
  const load = (file: string): Promise<Texture | undefined> => {
    const known = loaded.get(file) ?? readTexture(document, path.join(directory, `${file}.png`));
    loaded.set(file, known);
    return known;
  };
  const bare: string[] = [];
  for (const material of document.getRoot().listMaterials()) {
    if (material.getNormalTexture() && material.getOcclusionTexture()) continue;
    const atlas = material.getName().split('#')[1];
    const prefix = atlas ? `${name}_${atlas}` : name;
    const [normal, mask] = await Promise.all([load(`${prefix}_normal`), load(`${prefix}_mask`)]);
    if (normal && mask) {
      material.setNormalTexture(normal).getNormalTextureInfo()!.setTexCoord(ATLAS_TEXCOORD);
      material.setOcclusionTexture(mask).getOcclusionTextureInfo()!.setTexCoord(ATLAS_TEXCOORD);
    } else {
      bare.push(material.getName());
    }
  }
  return bare;
}

async function readTexture(document: Document, file: string): Promise<Texture | undefined> {
  const image = await readFile(file).catch(() => undefined);
  return image && document.createTexture(path.parse(file).name).setImage(image).setMimeType('image/png');
}
