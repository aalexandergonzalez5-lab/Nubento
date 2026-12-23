/**
 * Modelo de estación, como en las cartas de superficie (OMM-N.º 485, apéndice II-4): el círculo es el cielo, la pluma el
 * viento, y alrededor van temperatura, rocío, tiempo presente y presión. Acá, lo que se calcula y los dibujos.
 */
import type { EstacionMeteo } from '../../shared/estaciones.ts';
import { rocioDe } from './calculos.ts';

const NUDO = 1.852;
/** Nudos de la pluma, de 5 en 5 como en las cartas; null: sin viento informado o sin dirección. */
export const nudos = (e: Pick<EstacionMeteo, 'viento' | 'dir'>): number | null => (e.viento === null || (e.viento > 0 && e.dir === null) ? null : Math.min(150, Math.round(e.viento / NUDO / 5) * 5));

/** Octavos de cielo cubierto (0–8; 9: no se ve). Lo que informa el aeropuerto o, en las del SMN, lo que dice el texto. */
export function octavos(e: Pick<EstacionMeteo, 'nubes' | 'cielo'>): number | null {
  if (e.nubes !== undefined) return e.nubes;
  const s = (e.cielo ?? '').toLowerCase();
  if (/^cubierto/.test(s)) return 8;
  if (/algo nublado|ligeramente/.test(s)) return 2;
  if (/parcialmente/.test(s)) return 4;
  if (/mayormente|^nublado|muy nublado/.test(s)) return 6;
  if (/despejad/.test(s)) return 0;
  return null;
}

export type Tiempo = 'ts' | 'tsr' | 'tsg' | 'll1' | 'll2' | 'll3' | 'lz' | 'ch' | 'chf' | 'ni' | 'fz' | 'nb' | 'ne' | 'br' | 'hu' | 'po';
/** El tiempo presente más importante, para su símbolo. */
export function tiempo(cielo: string | null): Tiempo | null {
  const s = (cielo ?? '').toLowerCase().replace(/sin lluvia/, '');
  if (/tormenta/.test(s)) return /granizo/.test(s) ? 'tsg' : /lluvi|llovizn|precipit|chaparr/.test(s) ? 'tsr' : 'ts';
  if (/nieve|nevad/.test(s)) return 'ni';
  if (/congela/.test(s)) return 'fz';
  if (/chaparr/.test(s)) return /fuerte/.test(s) ? 'chf' : 'ch';
  if (/llovizn/.test(s)) return 'lz';
  if (/lluvi|precipit/.test(s)) return /fuerte|intens/.test(s) ? 'll3' : /débil|debil|leve/.test(s) ? 'll1' : 'll2';
  if (/niebla/.test(s)) return 'nb';
  if (/neblina/.test(s)) return 'ne';
  if (/humo/.test(s)) return 'hu';
  if (/bruma/.test(s)) return 'br';
  if (/polvo|arena/.test(s)) return 'po';
  return null;
}

/** Presión al nivel del mar: la publicada o, hasta 800 m, la de la estación llevada con su altura y temperatura. */
export function presionMar(e: Pick<EstacionMeteo, 'presion' | 'presionEn' | 'alt' | 'temp'>): number | null {
  if (e.presion === null || e.presionEn === null) return null;
  if (e.presionEn === 'mar') return e.presion;
  if (e.alt === null || e.temp === null || e.alt > 800) return null;
  const h = 0.0065 * e.alt;
  return e.presion * (1 - h / (e.temp + h + 273.15)) ** -5.257;
}

const entero = (x: number) => String(Math.round(x) || 0).replace('-', '−');
/** Lo que se escribe alrededor del círculo. */
export function datosModelo(e: EstacionMeteo) {
  const r = rocioDe(e), p = presionMar(e), d = e.r?.dp3?.[0];
  return {
    temp: e.temp === null ? '' : entero(e.temp),
    rocio: r === null ? '' : entero(r),
    pres: p === null ? '' : String(Math.round(p)),
    tend: d === undefined || p === null ? '' : `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1).replace('.', ',')}`,
    raf: e.rafaga === null ? '' : `R${Math.round(e.rafaga)}`,
    kt: nudos(e),
    oct: octavos(e),
    tp: tiempo(e.cielo),
  };
}

/** Lugar que ocupa una estación en pantalla (px). */
const ANCHO = 62, ALTO = 50;
export const Z_MIN = 2, Z_MAX = 12;
/** Desde qué acercamiento entra cada una sin pisar a otra; las que más datos dan van primero. */
export function desdeZoom(es: { lon: number; lat: number; puntos: number }[]): number[] {
  const xy = es.map((e) => [((e.lon + 180) / 360) * 512, ((1 - Math.log(Math.tan(Math.PI / 4 + (e.lat * Math.PI) / 360)) / Math.PI) / 2) * 512]);
  const orden = es.map((_, i) => i).sort((a, b) => es[b].puntos - es[a].puntos || a - b), out = es.map(() => Z_MAX), van: number[] = [];
  let quedan = orden;
  for (let z = Z_MIN; z < Z_MAX && quedan.length; z++) {
    const k = 2 ** z;
    quedan = quedan.filter((i) => {
      if (van.some((j) => Math.abs(xy[i][0] - xy[j][0]) * k < ANCHO && Math.abs(xy[i][1] - xy[j][1]) * k < ALTO)) return true;
      out[i] = z;
      van.push(i);
      return false;
    });
  }
  return out;
}

// ---------- dibujos ----------
/** Lado del dibujo de la pluma y del círculo (px). */
export const LADO = 88;
const R = 5.5, LARGO = 34;

/** La pluma apuntando al norte: el palo va hacia donde nace el viento y, en el hemisferio sur, las rayas a la izquierda. */
export function pluma(kt: number): string {
  if (!kt) return `M0 ${-R}V${-LARGO + 8}`;
  let y = -LARGO, d = `M0 ${-R}V${y}`, n = kt;
  for (; n >= 50; n -= 50, y += 8.5) d += `M0 ${y}L-13 ${y}L0 ${y + 7}Z`;
  // Una sola raya corta va un poco adentro, para no confundirla con una larga.
  if (kt === 5) y += 5;
  for (; n >= 10; n -= 10, y += 5) d += `M0 ${y}L-13 ${y - 4}`;
  if (n >= 5) d += `M0 ${y}L-7 ${y - 2.2}`;
  return d;
}
const circulo = (r: number) => `M${r} 0A${r} ${r} 0 1 1 ${-r} 0A${r} ${r} 0 1 1 ${r} 0Z`;
/** El cielo: trazo y relleno. */
export function cielo(o: number | null | 'calma'): { linea: string; lleno: string } {
  if (o === 'calma') return { linea: circulo(R + 3.6), lleno: '' };
  if (o === null) return { linea: '', lleno: circulo(2.6) };
  const c = circulo(R), porcion = (g: number) => {
    const a = (g * Math.PI) / 180;
    return `M0 0V${-R}A${R} ${R} 0 ${g > 180 ? 1 : 0} 1 ${(R * Math.sin(a)).toFixed(2)} ${(-R * Math.cos(a)).toFixed(2)}Z`;
  };
  if (o === 9) return { linea: `${c}M-3.9 -3.9L3.9 3.9M3.9 -3.9L-3.9 3.9`, lleno: '' };
  if (o <= 0) return { linea: c, lleno: '' };
  if (o >= 8) return { linea: c, lleno: c };
  return { linea: c, lleno: porcion(o <= 2 ? 90 : o <= 4 ? 180 : 270) };
}
const punto = (x: number, y: number, r = 1.9) => `M${x + r} ${y}A${r} ${r} 0 1 1 ${x - r} ${y}A${r} ${r} 0 1 1 ${x + r} ${y}Z`;
const coma = (x: number, y: number) => `${punto(x, y - 1, 1.7)}M${x + 1.7} ${y - 1}Q${x + 1.6} ${y + 3} ${x - 1.6} ${y + 3.6}Q${x + 0.4} ${y + 1.6} ${x} ${y}Z`;
const copo = (x: number, y: number) => [0, 60, 120].map((g) => {
  const a = (g * Math.PI) / 180, c = 3.1 * Math.cos(a), s = 3.1 * Math.sin(a);
  return `M${(x - c).toFixed(2)} ${(y - s).toFixed(2)}L${(x + c).toFixed(2)} ${(y + s).toFixed(2)}`;
}).join('');
const RAYO = 'M-5 7V-3H4L0 2L4.6 7M4.8 3.6V7.2H1.2', TRI = 'M-4.6 -1H4.6L0 7Z';
/** Símbolos de tiempo presente, en una caja de 16 × 16 centrada. */
export const TIEMPO: Record<Tiempo, { linea?: string; lleno?: string; nombre: string }> = {
  ts: { linea: RAYO, nombre: 'tormenta' },
  tsr: { linea: RAYO, lleno: punto(-0.5, -6.4, 1.8), nombre: 'tormenta con lluvia' },
  tsg: { linea: RAYO, lleno: 'M-3.4 -4.6H2.6L-0.4 -9Z', nombre: 'tormenta con granizo' },
  ll1: { lleno: punto(-3, 0) + punto(3, 0), nombre: 'lluvia débil' },
  ll2: { lleno: punto(-3, 2.4) + punto(3, 2.4) + punto(0, -2.8), nombre: 'lluvia' },
  ll3: { lleno: punto(-3.8, 0) + punto(3.8, 0) + punto(0, -4.6) + punto(0, 4.6), nombre: 'lluvia fuerte' },
  lz: { lleno: coma(-3, 0) + coma(3, 0), nombre: 'llovizna' },
  ch: { linea: TRI, lleno: punto(0, -4.8), nombre: 'chaparrones' },
  chf: { linea: `${TRI}M-2.8 2H2.8`, lleno: punto(0, -4.8), nombre: 'chaparrones fuertes' },
  ni: { linea: copo(-3.8, 0) + copo(3.8, 0), nombre: 'nieve' },
  fz: { linea: 'M-7 1A3.5 3.5 0 0 1 0 1A3.5 3.5 0 0 0 7 1', lleno: punto(-3.5, 1, 1.7), nombre: 'lluvia que se congela' },
  nb: { linea: 'M-6 -4H6M-6 0H6M-6 4H6', nombre: 'niebla' },
  ne: { linea: 'M-6 -2H6M-6 2H6', nombre: 'neblina' },
  br: { linea: 'M0 0C2 -4 6 -4 6 0C6 4 2 4 0 0C-2 -4 -6 -4 -6 0C-6 4 -2 4 0 0', nombre: 'bruma' },
  hu: { linea: 'M-5 7V-5Q-3 -8 -1 -5T3 -5T7 -5', nombre: 'humo' },
  po: { linea: 'M4 -4C1 -8 -5 -5 -3 -2C-1 1 4 0 4 3C4 7 -3 7 -4.4 3.6', nombre: 'polvo' },
};

export const TINTA = { oscuro: { tinta: '#f8fafc', halo: '#0f172a', temp: '#fca5a5', rocio: '#86efac', raf: '#fdba74' }, claro: { tinta: '#0f172a', halo: '#ffffff', temp: '#b91c1c', rocio: '#15803d', raf: '#c2410c' } } as const;

/** Ejemplo rotulado para el panel. */
export function ejemploSvg(): string {
  const c = cielo(8), p = pluma(25), t = TIEMPO.tsr;
  const k = (x: number, y: number, x2: number, y2: number) => `<path class="em-g" d="M${x} ${y}L${x2} ${y2}"/>`;
  const r = (x: number, y: number, a: string, tx: string) => `<text class="em-r" x="${x}" y="${y}" text-anchor="${a}">${tx}</text>`;
  return `<svg class="est-mod" viewBox="0 0 320 132" role="img" aria-label="Ejemplo: 27 grados arriba a la izquierda, punto de rocío 22 abajo, presión 1004 a la derecha, tormenta con lluvia, cielo cubierto y 25 nudos del noreste">
    ${k(104, 36, 128, 48) + k(104, 68, 121, 68) + k(104, 104, 128, 88) + k(218, 28, 190, 36) + k(218, 60, 196, 56) + k(218, 82, 200, 78) + k(218, 108, 164, 74)}
    <g transform="translate(158 68)"><g transform="scale(1.45)"><path class="em-l" transform="rotate(45)" d="${p}"/><path class="em-f" d="${c.lleno}"/><path class="em-l" d="${c.linea}"/><g transform="translate(-18 0)"><path class="em-l" d="${t.linea}"/><path class="em-f" d="${t.lleno}"/></g></g>
    <text class="em-t" x="-14" y="-15" text-anchor="end">27</text><text class="em-d" x="-14" y="29" text-anchor="end">22</text><text class="em-p" x="13" y="-3">1004</text><text class="em-s" x="13" y="13">−1,8</text></g>
    ${r(100, 40, 'end', 'Temperatura') + r(100, 72, 'end', 'Qué pasa ahora') + r(100, 108, 'end', 'Punto de rocío') + r(222, 32, 'start', 'Viento') + r(222, 64, 'start', 'Presión') + r(222, 86, 'start', 'Cambio en 3 h') + r(222, 112, 'start', 'Nubes')}
  </svg>`;
}
const mini = (cuerpo: string, vb = '-9 -9 18 18') => `<svg viewBox="${vb}" width="20" height="20" aria-hidden="true">${cuerpo}</svg>`;
/** Cómo se lee cada cosa. */
export function claveHtml(): string {
  const c = (o: number | null, tx: string) => `<span>${mini(`<path class="em-f" d="${cielo(o).lleno}"/><path class="em-l" d="${cielo(o).linea}"/>`)}${tx}</span>`;
  const v = (d: string, tx: string) => `<span><svg viewBox="-15 -37 18 16" width="20" height="20" aria-hidden="true"><path class="em-l em-f" d="${d}"/></svg>${tx}</span>`;
  return `<h3>Viento</h3><p class="ev-s">El palito sale hacia <b>de donde viene</b> el viento. Las rayas dicen cuánto:</p>
  <div class="em-c">${v('M0 -22V-34M0 -29L-7 -31.2', '10 km/h')}${v('M0 -22V-34L-13 -36', '20 km/h')}${v('M0 -22V-34L-13 -34L0 -26Z', '90 km/h')}<span>${mini(`<path class="em-l" d="${cielo(0).linea}${cielo('calma').linea}"/>`, '-11 -11 22 22')}calma</span></div>
  <p class="ev-s">Se suman: dos largas y una corta son unos 45 km/h. <b>R65</b> es una ráfaga de 65 km/h.</p>
  <h3>Nubes</h3><div class="em-c">${c(0, 'despejado')}${c(2, 'algo')}${c(4, 'la mitad')}${c(6, 'casi todo')}${c(8, 'cubierto')}${c(null, 'no informa')}</div>
  <h3>Qué pasa ahora</h3><div class="em-c">${(['ts', 'tsr', 'tsg', 'll1', 'll2', 'll3', 'lz', 'ch', 'ni', 'nb', 'ne', 'br'] as const).map((k) => `<span>${mini(`<path class="em-l" d="${TIEMPO[k].linea ?? ''}"/><path class="em-f" d="${TIEMPO[k].lleno ?? ''}"/>`, '-9 -10 18 19')}${TIEMPO[k].nombre}</span>`).join('')}</div>`;
}
