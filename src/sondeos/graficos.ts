/**
 * Un gráfico por pregunta, todos iguales de leer: la altura para arriba (km sobre el suelo) y para el costado, lo que se
 * mide. Cada uno con una frase armada con los números de ese sondeo. Diseño, cortes y frases de Nubento.
 */
import { aZ, es, thetaE, vientos, type Cuentas, type Parcela } from '../../shared/sondeo-calc.ts';
import { HUM_ALTA, HUM_BAJA } from '../../shared/sondeo-niveles.ts';
import type { PerfilResponse } from '../../shared/sondeos.ts';
import { n0, n1 } from '../inicio/texto.ts';

export interface Grafico {
  id: 'fuerza' | 'humedad' | 'viento' | 'carga';
  titulo: string;
  /** Qué dice en este sondeo. */
  dice: string;
  svg: string;
}

/** Cómo se lee cada uno: va en la guía, no en el sondeo. */
export const COMO_GRAFICOS: [titulo: string, como: string][] = [
  ['Con cuánta fuerza sube el aire', 'Naranja: el aire que sube está más caliente y sigue solo. Azul: está más frío y se frena.'],
  ['Dónde está la humedad', 'Cada barra es medio kilómetro de altura. Cuanto más larga y marcada, más húmedo.'],
  ['Cómo cambia el viento al subir', 'Más a la derecha, más fuerte. Las flechas muestran hacia dónde va, con el norte arriba.'],
  ['Qué tan cargado está el aire', 'Suma calor y humedad (theta-e). Si abajo está mucho más cargado que arriba, el aire es inestable.'],
];

export const GW = 360, GH = 236;
const L = 34, R = 74, T = 8, B = 24, KT = 1 / 0.514444;
const f = (n: number) => n.toFixed(1);
const km = (z: number) => n1(z / 1000);
const lugar = (z: number) => (z < 100 ? 'en el suelo' : `a ${km(z)} km`);
const DESDE = ['del norte', 'del noreste', 'del este', 'del sudeste', 'del sur', 'del sudoeste', 'del oeste', 'del noroeste'];

/** El marco: rejilla, kilómetros a la izquierda y valores abajo. `derecha`: lugar para rótulos. */
function marco(alto: number, x0: number, x1: number, marcas: number[], unidad: string, derecha = R) {
  const X = (v: number) => L + ((GW - L - derecha) * (v - x0)) / (x1 - x0), Y = (z: number) => GH - B - ((GH - T - B) * z) / alto;
  const paso = alto > 12_000 ? 3000 : 2000, kms = Array.from({ length: Math.floor(alto / paso) + 1 }, (_, i) => i * paso), der = GW - derecha;
  const base = `${kms.map((z) => `<path d="M${L} ${f(Y(z))}H${der}" class="gr-r"/><text x="${L - 5}" y="${f(Y(z) + 3)}" text-anchor="end">${z ? `${z / 1000} km` : 'suelo'}</text>`).join('')}${marcas.map((v, i) => `<path d="M${f(X(v))} ${T}V${GH - B}" class="gr-r"/><text x="${f(X(v))}" y="${GH - 9}" text-anchor="middle">${n0(v)}${i === marcas.length - 1 ? ` ${unidad}` : ''}</text>`).join('')}`;
  return { X, Y, base, der, linea: (q: { x: number; z: number }[]) => q.map((a, i) => `${i ? 'L' : 'M'}${f(X(a.x))} ${f(Y(a.z))}`).join('') };
}
const caja = (alt: string, dentro: string, clase = '') => `<svg viewBox="0 0 ${GW} ${GH}" class="sk gr${clase}" role="img" aria-label="${alt}">${dentro}</svg>`;
/** Rótulos del costado sin pisarse, de arriba para abajo. */
function costado(xs: { y: number; t: string }[], x: number) {
  xs.sort((a, b) => a.y - b.y);
  let ant = -99;
  return xs.map((q) => { const ty = (ant = Math.max(q.y, ant + 12)); return `<path d="M${x} ${f(q.y)}h4l3 ${f(ty - q.y)}" class="gr-m"/><text x="${x + 10}" y="${f(ty + 3.5)}" class="gr-t">${q.t}</text>`; }).join('');
}

/** Cuánto más caliente (o frío) queda el aire que sube que el de alrededor. */
function fuerza(c: Cuentas, pa: Parcela | null): Grafico | null {
  if (!pa) return null;
  const amb = new Map(c.perfil.map((q) => [q.p, q])), xs = pa.camino.flatMap((q) => { const a = amb.get(q.p); return a ? [{ z: a.z, x: q.tv - a.tv }] : []; });
  if (xs.length < 5) return null;
  const hay = pa.cape >= 100 && pa.lfc !== null && pa.el !== null, alto = Math.min(18_000, Math.max(12_000, hay ? pa.el! + 1500 : 0)), ys = xs.filter((q) => q.z <= alto);
  const tope = Math.max(6, Math.ceil(Math.max(...ys.map((q) => q.x)) / 2) * 2 + 1), M = marco(alto, -8, tope, [-5, 0, 5, 10].filter((v) => v <= tope), '°C', 78);
  const lado = (s: 1 | -1) => ys.slice(1).map((b, i) => { const a = ys[i]!, p = Math.max(0, s * a.x), q = Math.max(0, s * b.x); return p || q ? `M${f(M.X(0))} ${f(M.Y(a.z))}L${f(M.X(Math.max(-8, s * p)))} ${f(M.Y(a.z))}L${f(M.X(Math.max(-8, s * q)))} ${f(M.Y(b.z))}L${f(M.X(0))} ${f(M.Y(b.z))}Z` : ''; }).join('');
  // El empuje que cuenta es el de después del arranque, no el del suelo recalentado.
  const arriba = hay ? ys.filter((q) => q.z >= pa.lfc! && q.z <= pa.el!) : [], max = (arriba.length ? arriba : ys).reduce((a, q) => (q.x > a.x ? q : a)), hielo = hay && c.m10 !== null && c.m20 !== null && c.m10 > 0 && c.m20 < pa.el! && c.m10 > pa.lfc!;
  const marcas = hay ? costado([{ y: M.Y(pa.lcl), t: 'base' }, { y: M.Y(pa.lfc!), t: 'arranque' }, { y: M.Y(pa.el!), t: 'techo' }, ...(hielo ? [{ y: M.Y((c.m10! + c.m20!) / 2), t: 'granizo' }] : [])], M.der) : '';
  const dice = hay
    ? `A ${km(max.z)} km el aire que sube queda ${n1(max.x)} °C más caliente que el de alrededor: ahí empuja más fuerte.${pa.cin < -25 ? ` Antes tiene que pasar la tapa, lo azul, hasta los ${km(pa.lfc!)} km.` : ''}${hielo ? ' La franja celeste es donde más crece el granizo, si se forma una tormenta.' : ''}`
    : 'El aire que sube casi no queda más caliente que el de alrededor: a esa hora no tenía fuerza para armar una tormenta.';
  return { id: 'fuerza', titulo: 'Con cuánta fuerza sube el aire', dice,
    svg: caja('Diferencia de temperatura entre el aire que sube y el de alrededor, por altura', `${M.base}${hielo ? `<rect x="${L}" y="${f(M.Y(c.m20!))}" width="${M.der - L}" height="${f(M.Y(c.m10!) - M.Y(c.m20!))}" class="gr-hi"/>` : ''}<path d="${lado(1)}" class="sk-e gr-a"/><path d="${lado(-1)}" class="sk-n gr-a"/><path d="M${f(M.X(0))} ${T}V${GH - B}" class="gr-0"/><path d="${M.linea(ys.map((q) => ({ z: q.z, x: Math.max(-8, q.x) })))}" class="gr-l"/>${marcas}`) };
}

/** Humedad de cada medio kilómetro. */
function humedad(c: Cuentas): Grafico | null {
  const hr = c.perfil.map((q) => ({ z: q.z, h: Math.min(100, (100 * es(q.td)) / es(q.t)) })), alto = 12_000, capas: { z: number; h: number }[] = [];
  for (let z = 0; z < alto; z += 500) {
    const xs = hr.filter((q) => q.z >= z && q.z < z + 500);
    if (xs.length) capas.push({ z, h: xs.reduce((s, q) => s + q.h, 0) / xs.length });
  }
  if (capas.length < 8) return null;
  const M = marco(alto, 0, 100, [0, 50, 100], '%', 78);
  /** Capas seguidas que cumplen, desde 1 km de espesor. */
  const tramos = (ok: (h: number) => boolean, hasta: number) => {
    const out: [number, number][] = [];
    for (const q of capas) if (q.z < hasta && ok(q.h)) { const u = out.at(-1); if (u && u[1] === q.z) u[1] = q.z + 500; else out.push([q.z, q.z + 500]); }
    return out.filter(([a, b]) => b - a >= 1000);
  };
  const seco = tramos((h) => h <= HUM_BAJA, 9000).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0], moj = tramos((h) => h >= HUM_ALTA, 12_000)[0], abajo = capas.filter((q) => q.z < 1500), m = abajo.reduce((s, q) => s + q.h, 0) / Math.max(1, abajo.length);
  const dice = `Abajo, hasta 1,5 km, la humedad promedio era de ${n0(m)} %.${moj ? ` Entre ${km(moj[0])} y ${km(moj[1])} km estaba casi saturado: ahí había nubes.` : ''}${seco ? ` Entre ${km(seco[0])} y ${km(seco[1])} km había aire seco${seco[0] >= 2000 && m >= 60 ? ': si se mete en una tormenta, la lluvia se evapora, enfría el aire y refuerza las ráfagas' : ''}.` : ''}`;
  const rot = [...(seco ? [{ y: M.Y((seco[0] + seco[1]) / 2), t: 'aire seco' }] : []), ...(moj ? [{ y: M.Y((moj[0] + moj[1]) / 2), t: 'nubes' }] : [])];
  return { id: 'humedad', titulo: 'Dónde está la humedad', dice,
    svg: caja('Humedad relativa por altura', `${M.base}${capas.map((q) => `<rect x="${L}" y="${f(M.Y(q.z + 500) + 0.8)}" width="${f(Math.max(1, M.X(q.h) - L))}" height="${f(M.Y(q.z) - M.Y(q.z + 500) - 1.6)}" rx="1.5" class="gr-h" opacity="${f(0.3 + (0.7 * q.h) / 100)}"/>`).join('')}${costado(rot, M.der)}`) };
}

/** Velocidad del viento a cada altura, con los colores de la hodógrafa. */
function viento(d: PerfilResponse, c: Cuentas): Grafico | null {
  const vs = vientos(d.sondeo.niveles, c.perfil), techo = Math.min(12_000, vs.at(-1)?.z ?? 0);
  if (techo < 3000 || !aZ(vs, 0)) return null;
  const en = (z: number) => { const q = aZ(vs, z)!; return { z, x: Math.hypot(q.u, q.v) * KT, a: (Math.atan2(q.u, q.v) * 180) / Math.PI }; };
  const xs = [...Array.from({ length: Math.ceil(techo / 100) }, (_, i) => i * 100), techo].map(en), tope = Math.max(40, Math.ceil((Math.max(...xs.map((q) => q.x)) + 5) / 20) * 20), paso = tope > 100 ? 40 : 20;
  const M = marco(12_000, 0, tope, Array.from({ length: Math.floor(tope / paso) + 1 }, (_, i) => i * paso), 'nudos', 46), cortes = [0, 1000, 3000, 6000, 9000, 12_000];
  const tramos = cortes.slice(1).map((b, i) => { const q = xs.filter((a) => a.z >= cortes[i]! && a.z <= b); return q.length > 1 ? `<path d="${M.linea(q)}" class="ho-l ${i < 4 ? `c${i}` : 'gr-n'}"/>` : ''; }).join('');
  const hitos = [0, 1500, 3000, 6000, 9000, 12_000].filter((z) => z <= techo).map(en);
  // Flechas: hacia dónde va el aire, con el norte arriba.
  const flechas = hitos.map((q) => (q.x < 2 ? '' : `<g transform="translate(${GW - 22} ${f(Math.min(GH - B - 7, Math.max(T + 9, M.Y(q.z))))}) rotate(${f(q.a)})"><path d="M0 8V-8M-4.500-3.500 0-8l4.500 4.500" class="gr-f"/></g>`)).join('');
  const de = (q: { a: number }) => DESDE[Math.round(((q.a + 180 + 360) % 360) / 45) % 8]!;
  const s = xs[0]!, alt = xs.find((q) => q.z >= Math.min(6000, techo - 100))!;
  // Chorro de capas bajas: un máximo antes de los 2 km, bien marcado sobre lo que hay a 3 km.
  const bajo = xs.filter((q) => q.z <= 2000).reduce((a, q) => (q.x > a.x ? q : a)), tres = xs.find((q) => q.z >= 3000)!, ch = bajo.x >= 25 && bajo.z >= 200 && bajo.x - Math.min(...xs.filter((q) => q.z > bajo.z && q.z <= 3000).map((q) => q.x), tres.x) >= 10, norte = ch && Math.abs(((bajo.a + 180 + 540) % 360) - 180) <= 50;
  const dice = `${s.x < 2 ? 'Abajo casi no había viento' : `Abajo soplaba ${de(s)} a ${n0(s.x)} nudos`} y a ${km(alt.z)} km, ${de(alt)} a ${n0(alt.x)}${s.x < 2 ? ' nudos' : ''}.${ch ? ` A ${km(bajo.z)} km había un chorro de viento de ${n0(bajo.x)} nudos ${de(bajo)}${norte ? ', de los que suelen traer calor y humedad' : ''}.` : ''} ${c.cort6 === null ? '' : c.cort6 >= 12.5 ? 'Ese cambio con la altura ayuda a que las tormentas se organicen.' : 'Cambia poco con la altura: las tormentas se organizan menos.'}`.trim();
  return { id: 'viento', titulo: 'Cómo cambia el viento al subir', dice,
    svg: caja('Velocidad del viento por altura', `${M.base}${tramos}${hitos.map((q) => `<circle cx="${f(M.X(q.x))}" cy="${f(M.Y(q.z))}" r="3" class="ho-p"/>`).join('')}${flechas}`, ' ho') };
}

/** Theta-e: calor y humedad en un solo número. */
function carga(c: Cuentas): Grafico | null {
  const xs = c.perfil.filter((q) => q.z <= 9000).map((q) => ({ z: q.z, x: thetaE(q.t, q.td, q.p) - 273.15 }));
  if (xs.length < 20 || xs.at(-1)!.z < 6000) return null;
  const abajo = xs.filter((q) => q.z <= 1500).reduce((a, q) => (q.x > a.x ? q : a)), min = xs.filter((q) => q.z >= 1500 && q.z <= 7000).reduce((a, q) => (q.x < a.x ? q : a)), dif = abajo.x - min.x;
  const v = xs.map((q) => q.x), x0 = Math.floor(Math.min(...v) / 10) * 10, x1 = Math.ceil((Math.max(...v) + 1) / 10) * 10, paso = x1 - x0 > 50 ? 20 : 10;
  const M = marco(9000, x0, x1, Array.from({ length: Math.floor((x1 - x0) / paso) + 1 }, (_, i) => x0 + i * paso), '°C', 78);
  const dice = dif >= 5
    ? `El aire más cargado estaba ${lugar(abajo.z)} (${n0(abajo.x)} °C) y el más pobre a ${km(min.z)} km (${n0(min.x)} °C): ${n0(dif)} grados de diferencia. ${dif >= 20 ? 'Es mucha: si una tormenta mezcla esas capas, puede bajar aire con fuerza.' : dif >= 10 ? 'Es moderada: hay algo de inestabilidad entre esas capas.' : 'Es poca.'}`
    : 'Casi no baja con la altura: el aire de abajo no estaba más cargado que el de arriba, y eso es estable.';
  return { id: 'carga', titulo: 'Qué tan cargado está el aire', dice,
    svg: caja('Calor y humedad juntos (theta-e) por altura', `${M.base}<path d="${M.linea(xs)}L${f(M.X(x0))} ${f(M.Y(xs.at(-1)!.z))}L${f(M.X(x0))} ${f(M.Y(0))}Z" class="gr-ca"/><path d="${M.linea(xs)}" class="gr-cl"/>${dif >= 5 ? `${[abajo, min].map((q) => `<circle cx="${f(M.X(q.x))}" cy="${f(M.Y(q.z))}" r="4" class="ho-p gr-p"/>`).join('')}${costado([{ y: M.Y(abajo.z), t: 'más cargado' }, { y: M.Y(min.z), t: 'más pobre' }], M.der)}` : ''}`) };
}

export const graficos = (d: PerfilResponse, c: Cuentas, pa: Parcela | null): Grafico[] => [fuerza(c, pa), humedad(c), viento(d, c), carga(c)].filter((g): g is Grafico => !!g);
export const grafico = (g: Grafico) => `<figure class="gr-fig" data-gr="${g.id}"><h4 class="sec">${g.titulo}</h4><p>${g.dice}</p>${g.svg}</figure>`;
