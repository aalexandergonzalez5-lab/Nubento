/**
 * El cielo de la pantalla de inicio: lo que se ve mirando al norte (o al sur) desde el lugar. El color sale de la altura del Sol;
 * el Sol, la Luna, los planetas y las estrellas van donde están (proyección ortográfica: x = este-oeste, y = altura).
 * Las nubes son las del satélite, cada una con su forma, en su dirección; las tormentas, según a cuánto están (docs/inicio.md).
 */
import type { CieloSat, TormentaCerca } from '../../shared/inicio.ts';
import type { NubeId } from '../../shared/nubes.ts';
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

const puff = (x: number, y: number, s: number) => `<path transform="translate(${x} ${y}) scale(${s})" d="M-62 18a19 19 0 0 1 3-37 27 27 0 0 1 50-13 24 24 0 0 1 41 13 19 19 0 0 1 28 37z"/>`;
const hebra = (x: number, y: number, l: number) => `<path d="M${x} ${y}q${l * 0.3} -9 ${l * 0.62} -5t${l * 0.38} -9"/>`;
/** Cada nube con su forma, de unos 130 px de ancho, centrada en 0,0. */
const FORMA: Record<Exclude<NubeId, 'cb'>, string> = {
  ci: `<g class="cn-h">${hebra(-60, 4, 90)}${hebra(-34, 14, 100)}${hebra(-14, -6, 78)}</g>`,
  cs: `<g class="cn-h f">${hebra(-90, 6, 180)}${hebra(-70, 18, 170)}${hebra(-80, -8, 160)}${hebra(-50, 28, 130)}</g>`,
  yu: '<path class="cn-g" opacity=".6" d="M-118 0q34 -15 84 -13t92 -4 62 13q-22 17 -76 15t-92 4 -70 -15z"/>',
  ac: `<g class="cn-b">${[[-50, 0], [-24, -7], [2, 1], [28, -6], [53, 2], [-38, 15], [-11, 13], [16, 16], [41, 14]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="12" ry="6.500"/>`).join('')}</g>`,
  as: '<path class="cn-g" opacity=".72" d="M-122 -2q30 -14 74 -10t84 -4 86 12q-10 16 -58 15t-96 3 -90 -16z"/>',
  ns: '<path class="cn-o" opacity=".9" d="M-140 -22h280q12 22 -16 32 -20 12 -48 3 -22 14 -54 4 -28 12 -58 1 -30 11 -56 -3 -34 2 -48 -37z"/>',
  cu: `<g class="cn-b">${puff(0, 0, 0.62)}</g>`,
  sc: `<g class="cn-s">${puff(-46, 2, 0.6)}${puff(38, 4, 0.66)}${puff(-2, -3, 0.72)}</g>`,
  st: '<path class="cn-g" opacity=".7" d="M-130 0q40 -9 90 -6t96 -2 74 8q-30 10 -84 8t-104 2 -72 -10z"/>',
};
const nubeDe = (id: Exclude<NubeId, 'cb'>, x: number, y: number, s: number, op: number) => `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) scale(${s.toFixed(2)})" opacity="${op.toFixed(2)}">${FORMA[id]}</g>`;

/** Una tormenta vista de lejos: torre, yunque y base oscura, de alto `h` px, apoyada en 0,0. */
const torre = (h: number, rayos: boolean) => `<g transform="scale(${(h / 114).toFixed(3)}) translate(0 -14)"><path class="to-l" d="M-26 0l-6 14M-14 0l-6 14M-2 0l-6 14M22 0l-6 14"/>${rayos ? '<path class="to-r" d="M12 -10l-12 13h8l-7 13 17 -17h-8l8 -9z"/>' : ''}<path class="to-c" d="M-30 0C-44 -4 -44 -20 -33 -23C-42 -32 -36 -44 -26 -45C-33 -55 -26 -65 -17 -66C-20 -74 -18 -80 -13 -82C-30 -84 -48 -86 -62 -92C-50 -99 -20 -101 6 -100C40 -100 74 -97 96 -90C70 -84 44 -82 24 -80C29 -73 30 -66 24 -62C36 -58 38 -46 30 -42C42 -36 42 -24 34 -20C44 -14 42 -2 30 0Z"/><path class="to-m" d="M24 -80C29 -73 30 -66 24 -62C36 -58 38 -46 30 -42C42 -36 42 -24 34 -20C44 -14 42 -2 30 0L4 0C22 -8 18 -22 12 -28C22 -38 14 -50 6 -54C14 -64 10 -76 2 -82C30 -85 66 -87 96 -90C70 -84 44 -82 24 -80Z"/><path class="to-s" d="M-30 0C-42 -3 -43 -13 -38 -18Q0 -8 39 -15C42 -9 39 -1 30 0Z"/></g>`;

export interface CieloOpts {
  w: number;
  h: number;
  /** Altura del Sol (sirve antes de que llegue la astronomía). */
  alt: number;
  astro: Astro | null;
  /** Cuánta luz tapan y cuánto cielo cubren las nubes (0 a 1). */
  nubes: number;
  cubierto: number;
  tormenta: boolean;
  /** Hacia dónde se mira. */
  lado: 'N' | 'S';
  sat: CieloSat | null;
  /** El viento de abajo, por si el satélite no pudo medir cómo se mueven las nubes. */
  mov: { kmh: number; hacia: number } | null;
  tormentas: TormentaCerca[];
  /** Viento medido (km/h), para el molino; null si no hay dato. */
  viento: number | null;
}

/** El dibujo en capas, de atrás para adelante: así las nubes se mueven sin volver a dibujar nada (liviano para cualquier celular). */
export interface CieloCapas {
  fondo: string;
  lejos: string;
  /** El doble de ancho, y se repite: puede pasar sin fin. */
  cerca: string;
  lluvia: string;
  frente: string;
  /** Hacia dónde pasan las nubes de encima (px por segundo; positivo: a la derecha). 0: quietas. */
  paso: number;
  /** Segundos por vuelta del molino; 0: quieto. */
  giro: number;
}
export const molinoSvg = () => `<svg class="ci-molino" viewBox="-16 -16 32 32" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<path transform="rotate(${i * 36})" d="M-1-3 -3-14h6L1-3z"/>`).join('')}</svg>`;

/** Cuánto se corre en el dibujo lo que se mueve hacia un rumbo. Va acelerado, como una animación del satélite. */
export function pasoDe(mov: { kmh: number; hacia: number } | null, lado: 'N' | 'S'): number {
  if (!mov || mov.kmh < 3) return 0;
  // Si vienen de frente casi no se correrían de costado: igual se ven pasar, más despacio.
  const x = Math.sin(mov.hacia * RAD) * (lado === 'S' ? -1 : 1), k = Math.max(0.35, Math.abs(x));
  return Math.round((x < 0 ? -1 : 1) * Math.max(3, Math.min(26, mov.kmh * k * 0.25)) * 10) / 10;
}

export function cieloCapas(o: CieloOpts): CieloCapas {
  const { w, h, astro: a } = o;
  const piso = h - 24, sur = o.lado === 'S';
  const cx = w / 2;
  const R = Math.min(w / 2 - 26, 430), Ry = piso - 84;
  /** De qué lado cae un rumbo (1: a la derecha), o null si queda a la espalda. */
  const lado = (az: number) => (Math.cos(az * RAD) * (sur ? -1 : 1) < -0.05 ? null : cx + R * Math.sin(az * RAD) * (sur ? -1 : 1));
  const xy = (p: Pos): [number, number] => [cx + R * Math.cos(p.alt * RAD) * Math.sin(p.az * RAD) * (sur ? -1 : 1), piso - Ry * Math.sin(p.alt * RAD)];
  const camino = (ps: Pos[]) => ps.map((p, i) => { const [x, y] = xy({ alt: Math.max(0, p.alt), az: p.az }); return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; }).join('');
  const c = colores(o.alt, o.nubes, o.tormenta);
  let s = `<defs><linearGradient id="ci-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.arriba}"/><stop offset="1" stop-color="${c.abajo}"/></linearGradient>
    <radialGradient id="ci-s"><stop offset="0" stop-color="#fff3c4" stop-opacity=".95"/><stop offset=".25" stop-color="#ffd257" stop-opacity=".5"/><stop offset="1" stop-color="#ffb01f" stop-opacity="0"/></radialGradient></defs>
    <rect width="${w}" height="${piso + 2}" fill="url(#ci-g)"/>`;
  const tapado = 1 - (o.tormenta ? 0.9 : o.nubes * 0.75);
  if (a) {
    const noche = Math.max(0, Math.min(1, (-o.alt - 4) / 10)) * tapado;
    // Estrellas: solo la mitad del cielo que se tiene enfrente.
    if (noche > 0) s += a.estrellas.filter((e) => Math.cos(e.az * RAD) * (sur ? -1 : 1) > 0).map((e) => { const [x, y] = xy(e); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(1.9 - e.m * 0.4).toFixed(1)}" fill="#fff" opacity="${(noche * 0.9).toFixed(2)}"/>`; }).join('');
    const ve = (p: Pos) => lado(p.az) !== null || !sur;
    if (a.sol.arco.length && !sur) s += `<path d="${camino(a.sol.arco)}" class="ci-arco sol"/>`;
    if (a.luna.arco.length && a.luna.alt > 0 && !sur) s += `<path d="${camino(a.luna.arco)}" class="ci-arco luna"/>`;
    if (o.alt < -3)
      for (const p of a.planetas) {
        if (p.alt < 3 || !ve(p)) continue;
        const [x, y] = xy(p);
        s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4" class="ci-pl"/>`;
      }
    if (a.luna.alt > 0 && ve(a.luna)) {
      const [x, y] = xy(a.luna);
      s += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" opacity="${(0.55 + 0.45 * tapado).toFixed(2)}" class="${o.alt > 0 ? 'lu-dia' : ''}">${lunaSvg(a.luna, 14, 'ci-l')}</g>`;
    }
    if (a.sol.alt > -0.8 && ve(a.sol)) {
      const [x, y] = xy(a.sol);
      s += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" opacity="${(0.4 + 0.6 * tapado).toFixed(2)}"><circle r="62" fill="url(#ci-s)"/><circle r="15" fill="#ffc83d"/></g>`;
    }
  }
  const fondo = s, luz = `<g style="--l:${c.luz.toFixed(2)}"`;
  let lejos = '', cerca = '';
  /** Una nube de encima, y sus repeticiones a cada lado. */
  const pasa = (f: (x: number) => string, x: number) => f(x - w) + f(x) + f(x + w);
  if (o.sat) {
    // Las de lejos quedan cerca del horizonte y más chicas; las altas, más arriba.
    const partes = o.sat.partes.map((p) => ({ p, x: lado(p.az) })).filter((q) => q.x !== null && q.p.tipo !== 'cb').sort((m, n) => n.p.km - m.p.km);
    for (const { p, x } of partes) {
      const y = piso - 12 - Ry * Math.sin(Math.min(70, (Math.atan2(p.alto, p.km) / RAD) * 1.7) * RAD), z = (p.km < 40 ? 0.8 : 0.5) * (w < 600 ? 0.85 : 1.25), id = p.tipo as Exclude<NubeId, 'cb'>;
      lejos += nubeDe(id, x!, y, z, 0.55 + 0.4 * p.cubierto);
      if (p.cubierto > 0.65) lejos += nubeDe(id, x! + (x! < cx ? 1 : -1) * R * 0.24, y + 7, z * 0.85, 0.5 + 0.3 * p.cubierto);
    }
    // Lo que se tiene encima, arriba de todo.
    const id = o.sat.tipo === 'cb' ? 'ns' : (o.sat.tipo ?? 'cu');
    if (o.cubierto > 0.12) {
      const n = Math.max(1, Math.round(o.cubierto * Math.max(4, w / 170)));
      for (let i = 0; i < n; i++) cerca += pasa((x) => nubeDe(id, x, 40 + ((i * 53) % Math.max(30, piso * 0.36)), w < 600 ? 1 : 1.35, 0.85), ((i * 0.37 + 0.3) % 1) * w);
    }
    lejos = `${luz}>${lejos}</g>`;
    cerca = `${luz}>${cerca}</g>`;
  } else {
    const nn = o.tormenta ? 1 : o.nubes;
    if (nn > 0.1) {
      const cant = nn > 0.9 ? 6 : nn > 0.6 ? 4 : 2;
      cerca = `${luz} class="ci-nubes${o.tormenta ? ' ci-tor' : ''}">${Array.from({ length: cant }, (_, i) => pasa((x) => nubeSvg(x, 76 + ((i * 53) % Math.max(30, piso - 110)), (0.8 + ((i * 7) % 5) * 0.13) * (w > 700 ? 1.4 : 1), 0.62, i), ((i * 0.37 + 0.12) % 1) * w)).join('')}</g>`;
    }
  }
  s = '';
  // Las tormentas a la vista: más grandes cuanto más cerca.
  const ts = o.tormentas.flatMap((t) => { const x = lado(t.hacia); return t.km > 0 && x !== null ? [{ t, x: Math.max(44, Math.min(w - 44, x)), alto: Math.max(34, Math.min(92, piso - (w < 700 ? 148 : 70), 100 - 13 * Math.log2(Math.max(10, t.km) / 10))) }] : []; }), dichas: number[] = [];
  for (const { t, x, alto } of ts.slice(0, 5).sort((m, n) => n.t.km - m.t.km)) {
    s += `<g transform="translate(${x.toFixed(0)} ${piso})" style="--l:${Math.max(0.12, c.luz * (o.tormenta ? 0.72 : 1)).toFixed(2)};--r:${Math.max(2.5, Math.min(9, 60 / Math.max(1, t.rayosMin))).toFixed(1)}s;--e:-${(x % 7).toFixed(1)}s" class="to${t.rayosMin > 0 ? ' rayo' : ''}" data-ir="tormentas">${torre(alto, t.rayosMin > 0)}</g>`;
  }
  for (const { t, x, alto } of ts.slice(0, 5)) {
    if (dichas.some((d) => Math.abs(d - x) < 62)) continue;
    dichas.push(x);
    s += `<text x="${x.toFixed(0)}" y="${(piso - alto - 5).toFixed(0)}" class="to-t">${Math.round(t.km)} km${t.eta !== null && !t.baja && t.firme !== false ? ' · viene' : ''}</text>`;
  }
  // El doble de alta: cae y se repite.
  const lluvia = o.sat?.llueve ? `<g class="ci-llu">${Array.from({ length: Math.round(w / 12) }, (_, i) => { const x = ((i * 61.8) % w).toFixed(0), y = (i * 47) % h; return `<path d="M${x} ${y - h}l-4 15M${x} ${y}l-4 15M${x} ${y + h}l-4 15"/>`; }).join('')}</g>` : '';
  // Horizonte: pampa, una arboleda y la torre del molino. Las aspas van aparte y giran según el viento medido.
  const mx = w * 0.32;
  s += `<path class="ci-piso" d="M0 ${piso}Q${w * 0.25} ${piso - 5} ${w * 0.5} ${piso - 1}T${w} ${piso - 3}V${h}H0z"/>
    <g class="ci-sil"><path d="M${w * 0.64} ${piso}c-3-9 3-13 8-12 1-9 12-11 17-4 7-4 14 1 13 7 6 0 9 5 7 9z"/><path d="M${mx - 9} ${piso + 1}L${mx - 1.3} ${piso - 42}h2.6L${mx + 9} ${piso + 1}h-2l-2.4-13h-9.2l-2.4 13z"/></g>`;
  // Para qué lado es cada cosa, en el suelo.
  s += (sur ? [['E', 90], ['SE', 135], ['S', 180], ['SO', 225], ['O', 270]] as const : [['O', 270], ['NO', 315], ['N', 0], ['NE', 45], ['E', 90]] as const).map(([t, az]) => `<text x="${lado(az)!.toFixed(1)}" y="${piso + 18}" class="ci-card${t.length > 1 ? ' c2' : ''}">${t}</text>`).join('');
  return { fondo, lejos, cerca, lluvia, frente: s, paso: pasoDe(o.sat?.mov ?? o.mov, o.lado), giro: o.viento === null || o.viento < 2 ? 0 : Math.max(0.8, 60 / o.viento) };
}
