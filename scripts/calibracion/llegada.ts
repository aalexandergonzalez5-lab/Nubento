import { readFileSync, writeFileSync } from 'node:fs';
const { Celdas } = await import('/home/user/Nubento/server/rumbo.ts');
const { vivoEn } = await import('/home/user/Nubento/server/nucleos.ts');
const M = 60000, nom = process.argv[2], B = '/tmp/claude-0/s/024347663969/scratchpad/ll/ar/' + nom;
const f32 = (f: string) => { const b = readFileSync(f); return new Float32Array(new Uint8Array(b).buffer); };
const R = f32(B + '.ray'), fl: any[] = []; for (let i = 0; i < R.length; i += 3) fl.push({ t: R[i] * 1000, lon: R[i + 1], lat: R[i + 2] }); fl.sort((a, b) => a.t - b.t);
const W: any = {}; for (const h of [0, 3, 6, 9]) W[h] = f32(B + '.v' + h);
let T = 0;
const w = (lon: number, lat: number) => { const h = [0, 3, 6, 9].reduce((a, b) => (Math.abs(b - 2 - T / 3.6e6) < Math.abs(a - 2 - T / 3.6e6) ? b : a)); const j = Math.round((-15 - lat) * 2), i = Math.round((lon + 76) * 2); if (i < 0 || j < 0 || i > 60 || j > 60) return null; return [0, 1, 2, 3].map((k) => [W[h][2 * k * 61 * 61 + j * 61 + i], W[h][(2 * k + 1) * 61 * 61 + j * 61 + i]]) as any; };
const lb = (t: number) => { let a = 0, b = fl.length; while (a < b) { const m = (a + b) >> 1; fl[m].t < t ? (a = m + 1) : (b = m); } return a; };
const cel = new Celdas((a: number, b: number) => fl.slice(lb(a), lb(b)), w);
const fin = fl[fl.length - 1].t, out: any[] = [], t0 = Date.now();
// Casillas por minuto para buscar rápido.
const near = (lon: number, lat: number, a: number, b: number, km: number) => { const r: number[] = [], c = 111.3 * Math.cos(lat * Math.PI / 180), i1 = lb(b); for (let i = lb(a); i < i1; i++) { const f = fl[i], y = (f.lat - lat) * 110.6; if (y > km || y < -km) continue; const x = (f.lon - lon) * c; if (x * x + y * y <= km * km) r.push(f.t); } return r; };
for (let t = 40 * M; t < fin - 150 * M && Date.now() - t0 < 95000; t += 20 * M) {
  T = t; const cs = cel.en(t)!, antes = cel.en(t - 15 * M)!;
  const inf = cs.map((n: any) => { const m = n.motion, kx = 111.3 * Math.cos(n.lat * Math.PI / 180); const bx = m ? n.lon - m.kmh / 4 * Math.sin(m.heading * Math.PI / 180) / kx : 0, by = m ? n.lat - m.kmh / 4 * Math.cos(m.heading * Math.PI / 180) / 110.6 : 0;
    const pre = m && antes.map((o: any) => ({ o, d: Math.hypot((o.lon - bx) * kx, (o.lat - by) * 110.6) })).sort((x: any, y: any) => x.d - y.d)[0];
    const c5 = (k: number) => near(n.lon, n.lat, t - (k + 1) * 5 * M, t - k * 5 * M, 22).length / 5; return { r5: c5(0), r5a: c5(1), an: pre && pre.d < 25 ? pre.o.perMin : null }; });
  const P0 = { granizo: { c: 0, tam: 1 }, rafagas: { c: 0, kmh: 50 }, supercelda: { c: 0 } }; const aN = (c: any) => ({ id: 1, lon: c.lon, lat: c.lat, r: c.r, motion: c.motion, perMin: c.perMin, tend: c.tend, baja: c.tend < Math.log(.7) && c.antes != null && c.perMin < .8 * c.antes, salto: false, clase: 0, pel: P0, rg: { granizo: 0, rafagas: 0, supercelda: 0, lluvia: 0 } });
  const vis = new Set<string>();
  cs.forEach((n: any) => { for (let j = Math.floor((n.lat - 2) / .3); j <= (n.lat + 2) / .3; j++) for (let i = Math.floor((n.lon - 2) / .3); i <= (n.lon + 2) / .3; i++) vis.add(i + ',' + j); });
  for (const k of vis) { if (Math.random() > +(process.argv[3] ?? 0.12)) continue; const [i, j] = k.split(',').map(Number), lon = i * .3, lat = j * .3;
    const ds = cs.map((n: any, q: number) => ({ n, q, km: Math.hypot((n.lon - lon) * 111.3 * Math.cos(lat * Math.PI / 180), (n.lat - lat) * 110.6) })).filter((x: any) => x.km < 230);
    if (!ds.length || near(lon, lat, t - 15 * M, t, 20).length) continue;
    const v = vivoEn(cs.map(aN), lon, lat), c = ds.sort((x: any, y: any) => x.km - y.km)[0];
    const a = near(lon, lat, t, t + 150 * M, 15).sort((x, y) => x - y), z = a.findIndex((x, k) => a[k + 2] - x < 5 * M);
    out.push({ ob: z < 0 ? null : (a[z] - t) / M, cerca: c.km - c.n.r, v: v && [v.eta, v.firme, v.baja] });
  }
}
writeFileSync('/tmp/claude-0/s/024347663969/scratchpad/et5-' + nom + '.json', JSON.stringify(out)); console.log(nom, out.length, (Date.now() - t0) / 1000);
