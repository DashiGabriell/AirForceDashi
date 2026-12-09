// Mede um GLB no referencial que o JOGO usa depois do alignAirframe (JetModel.ts):
// confirma a direção do nariz e sugere a posição dos bocais (NOZZLES / EXHAUST_NOZZLES).
// Uso: node measure.js <modelo.glb>
const fs = require("fs");
const f = process.argv[2];
const b = fs.readFileSync(f);
const jl = b.readUInt32LE(12);
const j = JSON.parse(b.slice(20, 20 + jl).toString());
const bin = 20 + jl + 8;

let pts = [];
for (const m of j.meshes)
  for (const p of m.primitives) {
    const acc = j.accessors[p.attributes.POSITION];
    const bv = j.bufferViews[acc.bufferView];
    const stride = bv.byteStride || 12;
    const off = bin + (bv.byteOffset || 0) + (acc.byteOffset || 0);
    for (let i = 0; i < acc.count; i++) {
      const o = off + i * stride;
      pts.push([b.readFloatLE(o), b.readFloatLE(o + 4), b.readFloatLE(o + 8)]);
    }
  }
const nodes = (j.nodes || []).filter((n) => n.rotation || n.scale || n.matrix);
if (nodes.length) console.log("AVISO: nós com transformação; o resultado pode divergir do jogo", nodes);

const bounds = (P) => [0, 1, 2].map((k) => [Math.min(...P.map((q) => q[k])), Math.max(...P.map((q) => q[k]))]);
let bb = bounds(pts);
const size = bb.map(([a, c]) => c - a);
if (size[1] >= size[0] && size[1] >= size[2]) console.log("ERRO: Y é o maior eixo; o jogo vai girar o modelo em X. Refaça a orientação.");

// alignAirframe: média de Z (1 vértice a cada 12) < 0 → gira 180° em Y.
let mean = 0, n = 0;
for (let i = 0; i < pts.length; i += 12) { mean += pts[i][2]; n++; }
mean /= n;
if (mean < 0) pts = pts.map(([x, y, z]) => [-x, y, -z]);
bb = bounds(pts);
const s = 9 / (bb[2][1] - bb[2][0]);
const c = bb.map(([a, c2]) => (a + c2) / 2);
pts = pts.map((q) => q.map((v, k) => (v - c[k]) * s));
bb = bounds(pts);

// Nariz: ponta mais estreita em Z. O jogo voa para -Z.
const span = (lo, hi) => {
  const sl = pts.filter((q) => q[2] >= lo && q[2] <= hi);
  return sl.length ? Math.max(...sl.map((q) => q[0])) - Math.min(...sl.map((q) => q[0])) : 99;
};
const L = bb[2][1] - bb[2][0];
const front = span(bb[2][0], bb[2][0] + L * 0.12);
const back = span(bb[2][1] - L * 0.12, bb[2][1]);
console.log(`media_z=${mean.toFixed(3)} girado=${mean < 0} envergadura=${(bb[0][1] - bb[0][0]).toFixed(2)} altura=${(bb[1][1] - bb[1][0]).toFixed(2)}`);
console.log(front < back ? "OK: nariz em -Z (voa para frente)" : "ERRO: nariz em +Z, vai voar de ré. Rode prepare.py com --nose invertido.");

// Bocais: ponto mais traseiro da fuselagem central, fatias em X.
console.log("\nTraseira por fatia de X (procure os 'vales' de z = saída dos bocais):");
for (let x = -1.6; x <= 1.61; x += 0.2) {
  const sl = pts.filter((q) => q[0] >= x - 0.1 && q[0] < x + 0.1 && Math.abs(q[1]) < 1.0);
  if (!sl.length) continue;
  const zmax = Math.max(...sl.map((q) => q[2]));
  const near = sl.filter((q) => q[2] > zmax - 0.15);
  const ylo = Math.min(...near.map((q) => q[1])), yhi = Math.max(...near.map((q) => q[1]));
  console.log(`x ${x.toFixed(1).padStart(4)}  z_traseiro ${zmax.toFixed(2)}  y ${ylo.toFixed(2)}..${yhi.toFixed(2)}  (centro ${((ylo + yhi) / 2).toFixed(2)})`);
}
