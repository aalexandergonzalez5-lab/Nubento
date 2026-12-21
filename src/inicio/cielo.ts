/**
 * El cielo de la pantalla de inicio: lo que se ve mirando al norte desde el lugar. El color sale de la altura del Sol;
 * el Sol, la Luna, los planetas y las estrellas van donde están (proyección ortográfica: x = este-oeste, y = altura).
 */
import type { Astro, Pos } from './astro.ts';

const RAD = Math.PI / 180;
type RGB = [number, number, number];
/** Altura del Sol → color de arriba y del horizonte. */
const COLORES: [number, RGB, RGB][] = [
  [-18, [5, 11, 31], [13, 27, 62]],
  [-12, [8, 19, 52], [28, 45, 92]],
  [-6, [20, 38, 88], [122, 84, 128]],
  [-2, [30, 62, 126], [224, 128, 96]],
  [2, [38, 88, 164], [246, 180, 112]],
  [8, [38, 104, 190], [238, 210, 164]],
  [18, [32, 106, 200], [160, 206, 240]],
  [60, [24, 92, 188], [128, 190, 240]],
];
const mix = (a: RGB, b: RGB, k: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * k)) as RGB;
const css = (c: RGB) => `rgb(${c.join(' ')})`;

export function colores(alt: number, nubes: number, tormenta: boolean): { arriba: string; abajo: string; luz: number } {
  let i = COLORES.findIndex((c) => alt < c[0]);
  if (i < 0) i = COLORES.length;
  const a = COLORES[Math.max(0, i - 1)], b = COLORES[Math.min(COLORES.length - 1, i)];
  const k = b[0] === a[0] ? 0 : Math.max(0, Math.min(1, (alt - a[0]) / (b[0] - a[0])));
  const luz = Math.max(0, Math.min(1, (alt + 8) / 20));
  let up = mix(a[1], b[1], k), dn = mix(a[2], b[2], k);
  // Nublado: hacia el gris, según cuánta luz hay. Con tormenta encima, más oscuro.
  const g = mix([18, 24, 42], tormenta ? [62, 74, 96] : [122, 138, 162], luz), g2 = mix([28, 36, 60], tormenta ? [116, 126, 140] : [186, 197, 212], luz);
  const q = tormenta ? 0.88 : nubes * 0.72;
  up = mix(up, g, q);
  dn = mix(dn, g2, q);
  return { arriba: css(up), abajo: css(dn), luz };
}

export const nubeSvg = (x: number, y: number, s: number, op: number, i: number) =>
  `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${s})" opacity="${op}"><path class="ci-nube n${i}" d="M-62 18a19 19 0 0 1 3-37 27 27 0 0 1 50-13 24 24 0 0 1 41 13 19 19 0 0 1 28 37z"/></g>`;

/** Disco de la Luna con la parte iluminada, girado como se ve desde el lugar. `r` en px, centrado en 0,0. */
export function lunaSvg(l: Pick<Astro['luna'], 'ilum' | 'limbo' | 'giro'>, r: number, id: string, detalle = false): string {
  // Borde iluminado a la derecha: medio círculo más (o menos) la media elipse del terminador.
  const rx = Math.abs(1 - 2 * l.ilum) * r;
  const luz = `M0 ${-r}A${r} ${r} 0 0 1 0 ${r}A${rx.toFixed(2)} ${r} 0 0 ${l.ilum > 0.5 ? 1 : 0} 0 ${-r}Z`;
  // Los «mares» más grandes, con el norte arriba (posición aproximada): x hacia la derecha = este de la Luna.
  const mares = detalle
    ? `<g transform="rotate(${l.giro.toFixed(1)}) scale(${r / 100})" class="lu-mar">${[
        [-32, -52, 30, 24], [16, -46, 20, 18], [32, -14, 24, 18], [54, 4, 14, 22], [32, 20, 12, 11], [62, -30, 11, 14], [-58, -14, 28, 44], [-14, 34, 18, 14], [-38, 40, 11, 11], [-2, -8, 14, 9],
      ]
        .map(([x, y, a, b]) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}"/>`)
        .join('')}<circle cx="-10" cy="70" r="6" class="lu-cr"/></g>`
    : '';
  return `<circle r="${r}" class="lu-som"/><clipPath id="${id}"><path d="${luz}" transform="rotate(${(l.limbo - 90).toFixed(1)})"/></clipPath><g clip-path="url(#${id})"><circle r="${r}" class="lu-luz"/>${mares}</g>`;
}

export interface CieloOpts {
  w: number;
  h: number;
  /** Altura del Sol (sirve antes de que llegue la astronomía). */
  alt: number;
  astro: Astro | null;
  nubes: number;
  tormenta: boolean;
  /** Viento medido (km/h), para el molino; null si no hay dato. */
  viento: number | null;
}

export function cieloSvg(o: CieloOpts): string {
  const { w, h, astro: a } = o;
  const piso = h - 34;
  const cx = w / 2;
  const R = Math.min(w / 2 - 26, 430), Ry = piso - 78;
  const xy = (p: Pos): [number, number] => [cx + R * Math.cos(p.alt * RAD) * Math.sin(p.az * RAD), piso - Ry * Math.sin(p.alt * RAD)];
  const camino = (ps: Pos[]) => ps.map((p, i) => { const [x, y] = xy({ alt: Math.max(0, p.alt), az: p.az }); return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; }).join('');
  const c = colores(o.alt, o.nubes, o.tormenta);
  let s = `<defs><linearGradient id="ci-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.arriba}"/><stop offset="1" stop-color="${c.abajo}"/></linearGradient>
    <radialGradient id="ci-s"><stop offset="0" stop-color="#fff3c4" stop-opacity=".95"/><stop offset=".25" stop-color="#ffd257" stop-opacity=".5"/><stop offset="1" stop-color="#ffb01f" stop-opacity="0"/></radialGradient></defs>
    <rect width="${w}" height="${piso + 2}" fill="url(#ci-g)"/>`;
  const tapado = 1 - (o.tormenta ? 0.9 : o.nubes * 0.75);
  if (a) {
    const noche = Math.max(0, Math.min(1, (-o.alt - 4) / 10)) * tapado;
    // Estrellas: solo la mitad del cielo que se tiene enfrente.
    if (noche > 0) s += a.estrellas.filter((e) => Math.cos(e.az * RAD) > 0).map((e) => { const [x, y] = xy(e); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(1.9 - e.m * 0.4).toFixed(1)}" fill="#fff" opacity="${(noche * 0.9).toFixed(2)}"/>`; }).join('');
    if (a.sol.arco.length) s += `<path d="${camino(a.sol.arco)}" class="ci-arco sol"/>`;
    if (a.luna.arco.length && a.luna.alt > 0) s += `<path d="${camino(a.luna.arco)}" class="ci-arco luna"/>`;
    if (o.alt < -3)
      for (const p of a.planetas) {
        if (p.alt < 3) continue;
        const [x, y] = xy(p);
        s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4" class="ci-pl"/><text x="${(x + 7).toFixed(1)}" y="${(y + 4).toFixed(1)}" class="ci-t">${p.nombre}</text>`;
      }
    if (a.luna.alt > 0) {
      const [x, y] = xy(a.luna);
      s += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" opacity="${(0.55 + 0.45 * tapado).toFixed(2)}" class="${o.alt > 0 ? 'lu-dia' : ''}">${lunaSvg(a.luna, 14, 'ci-l')}<text x="21" y="4" class="ci-t">Luna</text></g>`;
    }
    if (a.sol.alt > -0.8) {
      const [x, y] = xy(a.sol);
      s += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" opacity="${(0.4 + 0.6 * tapado).toFixed(2)}"><circle r="62" fill="url(#ci-s)"/><circle r="15" fill="#ffc83d"/><text x="23" y="4" class="ci-t">${Math.round(a.sol.alt)}°</text></g>`;
    }
  }
  const nn = o.tormenta ? 1 : o.nubes;
  if (nn > 0.1) {
    const cant = nn > 0.9 ? 6 : nn > 0.6 ? 4 : 2;
    s += `<g class="ci-nubes${o.tormenta ? ' ci-tor' : ''}" style="--l:${c.luz.toFixed(2)}">${Array.from({ length: cant }, (_, i) => nubeSvg(((i * 0.37 + 0.12) % 1) * w, 84 + ((i * 53) % 90), (0.8 + ((i * 7) % 5) * 0.13) * (w > 700 ? 1.4 : 1), 0.62, i)).join('')}</g>`;
  }
  // Horizonte: pampa, una arboleda y el molino, que gira según el viento medido.
  const mx = w * 0.32;
  const giro = o.viento === null || o.viento < 2 ? 0 : Math.max(0.8, 60 / o.viento);
  s += `<path class="ci-piso" d="M0 ${piso}Q${w * 0.25} ${piso - 5} ${w * 0.5} ${piso - 1}T${w} ${piso - 3}V${h}H0z"/>
    <g class="ci-sil"><path d="M${w * 0.64} ${piso}c-3-9 3-13 8-12 1-9 12-11 17-4 7-4 14 1 13 7 6 0 9 5 7 9z"/><path d="M${mx - 9} ${piso + 1}L${mx - 1.3} ${piso - 42}h2.6L${mx + 9} ${piso + 1}h-2l-2.4-13h-9.2l-2.4 13z"/></g>
    <g transform="translate(${mx} ${piso - 45})"><g class="ci-molino${giro ? '' : ' quieto'}" style="--v:${giro.toFixed(1)}s">${Array.from({ length: 10 }, (_, i) => `<path transform="rotate(${i * 36})" d="M-1-3 -3-14h6L1-3z"/>`).join('')}</g></g>` +
    `<g class="ci-card"><text x="${cx - R}" y="${h - 12}" text-anchor="middle">Oeste</text><text x="${cx}" y="${h - 12}" text-anchor="middle">Norte</text><text x="${cx + R}" y="${h - 12}" text-anchor="middle">Este</text></g>`;
  return s;
}
