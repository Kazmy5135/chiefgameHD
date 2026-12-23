// 用引擎自己的 parseGlb 把 GLB 读一遍（只读引用引擎仓库）。用法：node engine_load.mjs 引擎目录 a.glb b.glb ...
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const [, , engine, ...files] = process.argv;
const { parseGlb } = await import(pathToFileURL(join(engine, 'src/engine/assets/gltfLoader.ts')).href);
const out = {};
for (const f of files) {
  const m = await parseGlb(new Uint8Array(readFileSync(f)), basename(f));
  const prims = m.nodes.flatMap((n) => n.primitives);
  out[basename(f)] = { nodes: m.nodes.length, draws: prims.length, tris: prims.reduce((s, p) => s + p.indices.length / 3, 0),
    joints: m.skins[0]?.joints.length ?? 0, clips: [...m.clips.keys()], materials: [...m.materials.keys()],
    ok: prims.every((p) => p.tangents && p.positions.every(Number.isFinite) && p.normals.every(Number.isFinite) && p.tangents.every(Number.isFinite)) };
}
console.log(JSON.stringify(out));
