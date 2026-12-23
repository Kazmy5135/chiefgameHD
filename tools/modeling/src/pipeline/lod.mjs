// 用 meshoptimizer（MIT）给每个部件减面，保 UV 和法线。用法：node lod.mjs in.json in.bin out.bin，结果长度打到 stdout。
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier as S } from '../../tools/node/node_modules/meshoptimizer/index.js';
await S.ready;
const [, , jf, bf, of] = process.argv;
const jobs = JSON.parse(readFileSync(jf, 'utf8'));
const b = readFileSync(bf);
const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const out = [], lens = [];
for (const j of jobs) {
  const v = new Float32Array(ab, j.v, j.nv * 3), a = new Float32Array(ab, j.a, j.nv * 5), f = new Uint32Array(ab, j.f, j.nf * 3);
  const row = [];
  for (const [level, t] of j.targets.entries()) {
    const lock = j.k === undefined ? null : new Uint8Array(ab, j.k, j.nv);
    const [idx] = S.simplifyWithAttributes(f, v, 3, a, 5, [0.35, 0.35, 0.35, 0.6, 0.6], lock, Math.min(j.nf, Math.max(12, Math.floor(t * j.nf))) * 3, j.errors[level], ['ErrorAbsolute']);
    row.push(idx.length); out.push(Buffer.from(idx.buffer, idx.byteOffset, idx.byteLength));
  }
  lens.push(row);
}
writeFileSync(of, Buffer.concat(out));
console.log(JSON.stringify(lens));
