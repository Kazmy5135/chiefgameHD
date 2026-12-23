import type { Accessor, Document, Mesh, Node } from '@gltf-transform/core';
import type { GeneratedLod } from './generateLods.ts';

export interface LodSource {
  readonly document: Document;
  /** 和最细一级最多差多少，米。 */
  readonly error: number;
}

/**
 * 把各级 GLB 的网格并进最细那个，由细到粗。各级节点同名；低级别挂成最细节点的子节点，
 * extras.lod 里写第几级和偏差。骨架、材质、贴图都用最细那个文件的。
 */
export function mergeLods(document: Document, lods: readonly LodSource[]): void {
  const nodes = meshNodes(document);
  const coarser = lods.map(({ document: source, error }) => ({
    error,
    nodes: meshNodes(source),
    copy: meshCopier(document),
  }));

  const [skin] = document.getRoot().listSkins();
  for (const { nodes: extra } of coarser) {
    for (const [name, node] of extra) {
      if (nodes.has(name)) continue;
      // 只在远处出现的件，最细一级里没有它
      const placeholder = document.createNode(name).setMatrix(node.getWorldMatrix());
      if (node.getSkin()) placeholder.setSkin(skin ?? null);
      document.getRoot().listScenes()[0].addChild(placeholder);
      nodes.set(name, placeholder);
    }
  }
  for (const [name, node] of nodes) {
    coarser.forEach(({ error, nodes: sources, copy }, index) => {
      const mesh = sources.get(name)?.getMesh();
      attachLevel(document, node, { level: index + 1, error, mesh: mesh && copy(mesh) });
    });
  }
}

/** 把减面得到的各级挂上去。 */
export function attachLods(document: Document, lods: readonly GeneratedLod[]): void {
  for (const node of meshNodes(document).values()) {
    lods.forEach(({ error, meshes }, index) => {
      const mesh = meshes.get(node.getMesh()!)!;
      const isGone = mesh.listPrimitives().length === 0;
      attachLevel(document, node, { level: index + 1, error, mesh: isGone ? undefined : mesh });
    });
  }
}

/** 没有网格表示到这一级就不画了。 */
function attachLevel(
  document: Document,
  node: Node,
  { level, error, mesh }: { level: number; error: number; mesh: Mesh | null | undefined },
): void {
  const child = document.createNode(`${node.getName()}_lod${level}`).setExtras({ lod: { level, error } });
  if (mesh) child.setMesh(mesh).setSkin(node.getSkin());
  node.addChild(child);
}

function meshNodes(document: Document): Map<string, Node> {
  const nodes = document
    .getRoot()
    .listNodes()
    .filter((node) => node.getMesh());
  const byName = new Map(nodes.map((node) => [node.getName(), node]));
  if (byName.size !== nodes.length) throw new Error('有重名的网格节点，各级对不上号');
  return byName;
}

/** 几个节点共用的网格只抄一份。 */
function meshCopier(document: Document): (mesh: Mesh) => Mesh {
  const [buffer] = document.getRoot().listBuffers();
  const materials = new Map(
    document
      .getRoot()
      .listMaterials()
      .map((material) => [material.getName(), material]),
  );
  const copies = new Map<Mesh, Mesh>();
  const copyAccessor = (source: Accessor): Accessor =>
    document
      .createAccessor()
      .setType(source.getType())
      .setArray(source.getArray()!.slice())
      .setNormalized(source.getNormalized())
      .setBuffer(buffer);

  return (source) => {
    const known = copies.get(source);
    if (known) return known;
    const mesh = document.createMesh(source.getName());
    for (const primitive of source.listPrimitives()) {
      const name = primitive.getMaterial()!.getName();
      const material = materials.get(name);
      if (!material) throw new Error(`低级别用了最细一级没有的材质 ${name}`);
      const copy = document.createPrimitive().setMaterial(material);
      copy.setIndices(copyAccessor(primitive.getIndices()!));
      for (const semantic of primitive.listSemantics()) {
        copy.setAttribute(semantic, copyAccessor(primitive.getAttribute(semantic)!));
      }
      mesh.addPrimitive(copy);
    }
    copies.set(source, mesh);
    return mesh;
  };
}
