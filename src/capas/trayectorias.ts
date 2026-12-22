/**
 * Geometría del «hacia dónde va»: zona por donde podría pasar una tormenta, marcas cada tantos minutos y rumbos.
 * Lógica pura (sin DOM ni mapa). El movimiento lo mide el servidor con dos imágenes del satélite; acá solo se
 * proyecta, así que es una ESTIMACIÓN: supone que la tormenta sigue igual. No dice si crece o se deshace.
 */

/** Diferencia entre dos ángulos (grados, 0..180). */
export const angleDiff = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

export interface Uncertainty {
  /** Desvío de rumbo posible hacia cada lado (grados). */
  deg: number;
  /** Fracción de velocidad (0,3 = puede ir 30 % más lenta o más rápida). */
  speed: number;
}

/**
 * Cuánto se puede desviar una tormenta, a partir de lo que se midió (no se inventa: cuanto más difieren las medidas
 * entre sí, más ancha la zona):
 *  - base: 12°;
 *  - la mitad de la diferencia entre el rumbo medido y el recorrido observado en las imágenes anteriores;
 *  - un tercio de la dispersión de rumbos de las tormentas vecinas.
 * Velocidad: ±20 % más la mitad de la diferencia relativa con el recorrido observado. Topes: 10–45° y 20–50 %.
 */
export function uncertainty(o: { heading: number; kmh: number; pastHeading?: number; pastKmh?: number; neighborHeadings?: number[] }): Uncertainty {
  let deg = 12;
  let speed = 0.2;
  if (o.pastHeading !== undefined && o.pastKmh !== undefined && o.pastKmh >= 5) {
    deg += angleDiff(o.heading, o.pastHeading) / 2;
    speed += Math.abs(o.pastKmh - o.kmh) / Math.max(o.kmh, 5) / 2;
  }
  const n = o.neighborHeadings ?? [];
  if (n.length >= 2) deg += Math.max(...n.map((h) => angleDiff(h, o.heading))) / 3;
  return { deg: Math.min(45, Math.max(10, deg)), speed: Math.min(0.5, Math.max(0.2, speed)) };
}

/**
 * Zona por donde podría pasar el núcleo hasta `minutes` (en píxeles de la grilla, y hacia abajo): una cuña con la
 * punta redondeada en la tormenta (radio r0) que se abre ±deg y llega hasta lo que recorrería un `speed` más rápido.
 */
export function conePolygon(cx: number, cy: number, vx: number, vy: number, minutes: number, u: Uncertainty, r0: number, arcSteps = 12): [number, number][] {
  const th = Math.atan2(vy, vx);
  const a = (u.deg * Math.PI) / 180;
  const far = Math.hypot(vx, vy) * minutes * (1 + u.speed) + r0;
  const pts: [number, number][] = [];
  // Atrás: medio círculo alrededor de la tormenta.
  for (let i = 0; i <= arcSteps; i++) {
    const t = th + a + Math.PI / 2 + ((Math.PI - 2 * a) * i) / arcSteps;
    pts.push([cx + r0 * Math.cos(t), cy + r0 * Math.sin(t)]);
  }
  // Adelante: el arco lejano, de un lado al otro.
  for (let i = 0; i <= arcSteps; i++) {
    const t = th - a + (2 * a * i) / arcSteps;
    pts.push([cx + far * Math.cos(t), cy + far * Math.sin(t)]);
  }
  pts.push(pts[0]);
  return pts;
}

/**
 * Marcas "a lo ancho" del recorrido estimado (en píxeles de la grilla): en cada minuto de `minutes`, una barra
 * perpendicular al movimiento, centrada donde estaría el núcleo. Mide el ancho de la tormenta (`halfW` de cada lado)
 * más lo que se podría desviar hacia los costados a esa distancia (±deg): lejos es más ancha porque es menos segura.
 */
export function frontBars(cx: number, cy: number, vx: number, vy: number, halfW: number, deg: number, minutes: number[]): { m: number; a: [number, number]; b: [number, number] }[] {
  const v = Math.hypot(vx, vy);
  if (!v) return [];
  const ux = -vy / v;
  const uy = vx / v;
  const tan = Math.tan((deg * Math.PI) / 180);
  return minutes.map((m) => {
    const x = cx + vx * m;
    const y = cy + vy * m;
    const h = halfW + v * m * tan;
    return { m, a: [x - ux * h, y - uy * h], b: [x + ux * h, y + uy * h] };
  });
}

/** Rumbo en 16 puntos, abreviado en castellano: N, NNE, NE, ENE, E… (O = oeste). */
export function headingShort(deg: number): string {
  const names = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
  return names[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}
