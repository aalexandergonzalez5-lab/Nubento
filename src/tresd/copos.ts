/** Ruido de nube de 64³ que se repite sin costura: bultos redondos como los de un coliflor (celdas de Worley) sobre un ruido suave. */
export function copos(N = 64): Uint8Array {
  const out = new Float32Array(N ** 3), al = (x: number, y: number, z: number, s: number) => { const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s * 53.3) * 43758.5453; return h - Math.floor(h); };
  const suave = (P: number, w: number) => {
    const e = N / P, t = Float32Array.from({ length: P ** 3 }, (_, k) => al(k % P, Math.floor(k / P) % P, Math.floor(k / P / P), P));
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const a = Math.floor(x / e), b = Math.floor(y / e), c = Math.floor(z / e), s = (v: number) => v * v * (3 - 2 * v), f = s(x / e - a), g = s(y / e - b), h = s(z / e - c), A = (a + 1) % P, B = ((b + 1) % P) * P, C = ((c + 1) % P) * P * P, b0 = b * P, c0 = c * P * P;
      const p = (t[a + b0 + c0] * (1 - f) + t[A + b0 + c0] * f) * (1 - g) + (t[a + B + c0] * (1 - f) + t[A + B + c0] * f) * g, q = (t[a + b0 + C] * (1 - f) + t[A + b0 + C] * f) * (1 - g) + (t[a + B + C] * (1 - f) + t[A + B + C] * f) * g;
      out[(z * N + y) * N + x] += w * (p * (1 - h) + q * h);
    }
  };
  // Distancia al punto más cercano, con un punto al azar por casilla.
  const bultos = (P: number, w: number) => {
    const e = N / P, pt = Float32Array.from({ length: P ** 3 * 3 }, (_, k) => { const c = Math.floor(k / 3); return al(c % P, Math.floor(c / P) % P, Math.floor(c / P / P), P * 7 + (k % 3)); });
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const X = x / e, Y = y / e, Z = z / e, a = Math.floor(X), b = Math.floor(Y), c = Math.floor(Z);
      let m = 9;
      for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const o = (((a + i + P) % P) + (((b + j + P) % P) + ((c + k + P) % P) * P) * P) * 3, dx = a + i + pt[o] - X, dy = b + j + pt[o + 1] - Y, dz = c + k + pt[o + 2] - Z, d = dx * dx + dy * dy + dz * dz;
        if (d < m) m = d;
      }
      out[(z * N + y) * N + x] += w * (1 - Math.min(1, Math.sqrt(m)));
    }
  };
  suave(4, 0.42); suave(8, 0.2);
  bultos(4, 0.5); bultos(8, 0.28); bultos(16, 0.14);
  const o = Float32Array.from(out).sort(), a = o[Math.floor(o.length * 0.01)], b = o[Math.floor(o.length * 0.99)];
  return Uint8Array.from(out, (v) => Math.max(0, Math.min(1, (v - a) / (b - a))) * 255);
}
