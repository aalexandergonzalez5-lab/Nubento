// Corre azShearField de Nubento (sin cambios) sobre las teselas que arma prep.py y lo compara con MRMS:
// el pico propio a ≤ 4 px del máximo de MRMS (donde hay velocidad completa alrededor) y, para cada umbral, cuántos
// píxeles lo superan y cuántos son «falsos» (MRMS < 5 × 10⁻³ s⁻¹ en ±4 px). Uso: node compara.ts SALIDA
import { readFileSync } from 'node:fs';
import { azShearField, ROT_MIN_DBZ } from '../../src/radar/derivados.ts';
const base = process.argv[2];
const meta = JSON.parse(readFileSync(base + '.json', 'utf8')), W = meta.w, n = W * W;
const xs = meta.tiles.map((t: { x: number }) => t.x), ys = meta.tiles.map((t: { y: number }) => t.y);
const X0 = Math.min(...xs), Y0 = Math.min(...ys), TW = (Math.max(...xs) - X0 + 1) * W, TH = (Math.max(...ys) - Y0 + 1) * W;
const o = new Float32Array(TW * TH).fill(NaN), m = new Float32Array(TW * TH).fill(NaN), vv = new Float32Array(TW * TH).fill(NaN);
for (const t of meta.tiles) {
  const a = new Float32Array(readFileSync(`${base}_${t.x}_${t.y}.bin`).buffer.slice(0));
  const f = azShearField(a.subarray(0, n), a.subarray(n, 2 * n), W, W, { z: meta.z, x: t.x, y: t.y, lat: meta.lat, lon: meta.lon }, ROT_MIN_DBZ);
  for (let i = 0; i < n; i++) {
    const k = ((t.y - Y0) * W + Math.floor(i / W)) * TW + (t.x - X0) * W + (i % W);
    o[k] = -f[i]; // hemisferio norte: ciclónico = antihorario = positivo, como MRMS
    m[k] = a[2 * n + i];
    vv[k] = a[i];
  }
}
const box = (arr: Float32Array, k: number, R: number) => {
  let b = -Infinity;
  const x = k % TW, y = (k / TW) | 0;
  for (let dy = -R; dy <= R; dy++)
    for (let dx = -R; dx <= R; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= TW || yy >= TH) continue;
      const u = arr[yy * TW + xx];
      if (u > b) b = u;
    }
  return b;
};
let km = -1, mm = -Infinity;
for (let k = 0; k < m.length; k++) {
  if (!(m[k] > mm)) continue;
  let c = 0;
  const x = k % TW, y = (k / TW) | 0;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (vv[(y + dy) * TW + x + dx] === vv[(y + dy) * TW + x + dx]) c++;
  if (c >= 20) { mm = m[k]; km = k; }
}
const TS = [3, 4, 5, 6, 8];
const tot = TS.map(() => 0), fal = TS.map(() => 0);
for (let k = 0; k < o.length; k++) TS.forEach((T, j) => { if (o[k] >= T) { tot[j]++; if (box(m, k, 4) < 5) fal[j]++; } });
console.log(`${base}: pico ${box(o, km, 4).toFixed(1)} (MRMS ${mm}) | ${TS.map((T, j) => `≥${T}: ${tot[j]} (falsos ${fal[j]})`).join('  ')}`);
