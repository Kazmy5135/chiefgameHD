import { join } from 'node:path';
import type { Node } from '@gltf-transform/core';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { mapModel, vec3 } from '../../src/plugins/creatures/kit.ts';
import { hunterBlockout, loadHunter } from '../../src/plugins/hunter/definition.ts';
import { readContent } from '../../tools/lib/content.ts';
import { createGltfIO } from '../../tools/lib/gltf.ts';
import { ROOT } from '../../tools/lib/paths.ts';

const content = readContent();
const prefab = z.object({
  components: z.object({ HunterBody: z.object({ definition: z.string() }) }),
  children: z.array(z.object({ name: z.string(), components: z.record(z.string(), z.any()) })),
});

/** 骨头从父到子排好，和引擎载进来的一样。 */
async function readNodes(gltf: string): Promise<{ name: string; nodes: never[] }> {
  const io = await createGltfIO();
  const document = await io.read(join(ROOT, 'public/assets', gltf));
  const nodes: object[] = [];
  const visit = (node: Node, parent: number): void => {
    const index =
      nodes.push({
        name: node.getName(),
        parent,
        translation: node.getTranslation(),
        rotation: node.getRotation(),
        scale: node.getScale(),
        primitives: [],
      }) - 1;
    for (const child of node.listChildren()) visit(child, index);
  };
  for (const node of document.getRoot().listScenes()[0].listChildren()) visit(node, -1);
  return { name: gltf, nodes: nodes as never[] };
}

it.each(['barto'])(
  '%s 的正式身体：骨头都对得上，关节差不到 1 厘米',
  async (name) => {
    const { components, children } = content.load(`prefabs/hunters/${name}`, prefab);
    const path = components.HunterBody.definition;
    const { rig } = loadHunter(content, path, hunterBlockout(content, path));
    const skin = children.find((child) => child.name === 'skin')!.components.Model.gltf as string;
    const mapped = mapModel(rig, await readNodes(skin));
    const matched = mapped.filter(({ source }) => source >= 0);
    expect(matched.length).toBeGreaterThan(40);
    for (const { name: bone, source, position } of matched) {
      expect(vec3.distance(position, rig.skeleton.bindPosition[source]), bone).toBeLessThan(0.01);
    }
  },
  60_000,
);
