/**
 * Qué se puede sacar en limpio de un sondeo, tema por tema. Lo usan la ficha, la imagen para descargar y Nubi, así
 * dicen siempre lo mismo. Las cuentas están en sondeo-calc.ts; los cortes y las palabras son criterio de Nubento, y todo
 * habla del aire a la hora del globo: no es un pronóstico ni un aviso.
 */
import { SHIP_CINCO_CM, SHIP_CON_SUP, SUPERCELL_SHEAR_MS, KT_MS, SHIP_FAVORABLE, ship } from './modelos.ts';
import { aEscala, cortesDe, nivelDe, type Medida } from './sondeo-niveles.ts';
import { enP, mezcla, type Cuentas } from './sondeo-calc.ts';

export type TemaSondeo = 'energia' | 'tapa' | 'organizacion' | 'giro' | 'granizo' | 'rafagas' | 'lluvia' | 'humedad';
export interface Punto {
  id: TemaSondeo;
  nombre: string;
  /** Una o dos palabras. */
  corto: string;
  /** 0 nada, 1 algo, 2 bastante, 3 mucho. */
  n: 0 | 1 | 2 | 3;
  texto: string;
  /** El número en que se apoya, para mostrarlo en una barra de bajo a muy alto (sondeo-niveles.ts). */
  medida?: { k: Medida; v: number; nombre: string; valor: string; cortes: string[] };
}
/** Cómo se agrupan en pantalla. */
export const GRUPOS_ANALISIS: { t: string; ids: TemaSondeo[] }[] = [
  { t: 'Para que se formen tormentas', ids: ['energia', 'tapa', 'humedad'] },
  { t: 'Para que se organicen y duren', ids: ['organizacion', 'giro'] },
  { t: 'Qué podrían traer', ids: ['granizo', 'rafagas', 'lluvia'] },
];
const n0 = (x: number) => (Math.round(x) || 0).toLocaleString('es-AR').replace('-', '−');
const n1 = (x: number) => (Math.round(x * 10) / 10 || 0).toLocaleString('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace('-', '−');
const kt = (ms: number) => n0(ms / KT_MS);
const niv = (k: Medida, v: number) => nivelDe(k, v)!.n;
/** `div`: para mostrar la cortante en nudos. */
const med = (k: Medida, v: number, nombre: string, u: string, f = n0, div = 1): Punto['medida'] => ({ k, v, nombre, valor: `${f(v / div)} ${u}`.trim(), cortes: cortesDe(k).map((x) => f((aEscala(k, 1) * x) / div)) });

/** Índice de granizo del SPC con lo medido (null si falta algo). */
export function shipDe(c: Cuentas): number | null {
  const m = c.mas, i = m && c.perfil.find((q) => q.p <= m.p0), t5 = enP(c.perfil, 500, 't');
  return !m || !i || t5 === null || c.grad75 === null || c.cort6 === null || c.cero === null ? null : ship(m.cape, mezcla(i.td, i.p) * 1000, c.grad75, t5, c.cort6, c.cero);
}

/** Capas con el aire casi saturado (de 300 m o más, hasta 9 km): donde había nubes. En km sobre el suelo. */
export function nubes(c: Cuentas): [number, number][] {
  const out: [number, number][] = [];
  let a: number | null = null, b = 0;
  for (const q of [...c.perfil.filter((x) => x.z <= 9000), null]) {
    if (q && q.t - q.td <= 2) {
      a ??= q.z;
      b = q.z;
    } else if (a !== null) {
      if (b - a >= 300) out.push([a / 1000, b / 1000]);
      a = null;
    }
  }
  return out;
}

export function analizar(c: Cuentas): Punto[] {
  const out: Punto[] = [], m = c.mez, mu = c.mas, s = c.perfil[0];
  const pon = (id: TemaSondeo, nombre: string, corto: string, n: number, texto: string, medida?: Punto['medida']) => out.push({ id, nombre, corto, n: n as Punto['n'], texto, medida });
  if (m && mu) {
    const e = niv('cape', m.cape), solo = m.cape < 100 && mu.cape >= 500;
    pon('energia', 'Energía', ['casi nada', 'algo', 'bastante', 'mucha'][solo ? 1 : e], solo ? 1 : e,
      solo ? `Cerca del suelo no hay, pero sí en una capa de aire más fina: hasta ${n0(mu.cape)} J/kg.` : `El CAPE de la capa mezclada es ${n0(m.cape)} J/kg${mu.cape - m.cape >= 300 ? ` y el del aire más inestable llega a ${n0(mu.cape)}` : ''}.${m.cape >= 100 && m.el !== null ? ` Las tormentas podrían crecer hasta unos ${n0(m.el / 1000)} km sobre el suelo.` : ''}`, solo ? undefined : med('cape', m.cape, 'CAPE', 'J/kg'));
    if (m.cape >= 100) {
      const t = -m.cin, k = niv('cin', m.cin), falta = c.conv !== null && s && c.conv > s.t + 1;
      pon('tapa', 'Tapa', ['casi no hay', 'algo', 'fuerte', 'muy fuerte'][k], k,
        `${k === 0 ? 'El aire podía subir casi sin freno.' : `Frenaba ${n0(t)} J/kg: hace falta ${k === 1 ? 'calor o un frente' : 'mucho calor o un frente fuerte'} para que arranquen.`}${!falta ? '' : c.conv! > 45 ? ' El calor solo no alcanzaría.' : ` Solo por calor, tendría que hacer unos ${n0(c.conv!)} °C.`}`, med('cin', m.cin, 'CIN', 'J/kg'));
    }
  }
  if (c.cort6 !== null) {
    const o = niv('cort6', c.cort6), hay = !m || m.cape >= 100 || (mu?.cape ?? 0) >= 500;
    pon('organizacion', 'Organización', ['muy poca', 'poca', 'buena', 'muy buena'][o], o,
      `El viento cambia ${kt(c.cort6)} nudos entre el suelo y 6 km: ${['si hay tormentas, duran poco y son desordenadas', 'si hay tormentas, cuesta que se organicen', 'alcanza para tormentas en grupos o en línea', 'alcanza para que se organicen y duren, incluso como superceldas'][o]}.${!hay && o > 1 ? ' Pero falta energía.' : ''}`, med('cort6', c.cort6, 'Cortante 0–6 km', 'nudos', n0, KT_MS));
  }
  if (c.hel3 !== null) {
    const g = niv('hel3', c.hel3);
    pon('giro', 'Rotación', ['no ayuda', 'algo', 'favorable', 'muy favorable'][g], g,
      `La helicidad de 0 a 3 km es ${n0(c.hel3)} m²/s². En el hemisferio sur, la negativa ayuda a que una tormenta gire${g >= 2 ? ', y esta es alta' : g === 1 ? ', y esta es moderada' : ', y acá no alcanza'}.`, med('hel3', c.hel3, 'Helicidad 0–3 km', 'm²/s²'));
  }
  const sh = shipDe(c);
  if (sh !== null && mu) {
    const g = mu.cape < 300 ? 0 : sh >= SHIP_CINCO_CM ? 3 : sh >= SHIP_FAVORABLE || (sh >= SHIP_CON_SUP && c.cort6! >= SUPERCELL_SHEAR_MS) ? 2 : 1;
    pon('granizo', 'Granizo', ['sin señal', 'chico, si hay', 'puede ser grande', 'puede ser muy grande'][g], g,
      `${['Falta energía para que se forme.', 'Si hay tormentas, lo más probable es que sea chico o no llegue.', 'Si se forma una tormenta fuerte, el ambiente deja que crezca grande.', 'Si se forma una supercelda, el ambiente es muy bueno para granizo muy grande.'][g]} Índice SHIP: ${n1(sh)}. El cero grado está a ${n1(c.cero! / 1000)} km del suelo${c.cero! > 4500 && g ? ': el más chico se derrite al caer' : ''}.`, mu.cape < 300 ? undefined : med('ship', sh, 'SHIP', '', n1));
  }
  if (c.dcape !== null) {
    const r = niv('dcape', c.dcape), hay = !mu || mu.cape >= 300;
    pon('rafagas', 'Ráfagas', !hay ? 'sin tormentas' : ['débiles', 'algo', 'fuertes', 'muy fuertes'][r], hay ? r : 0,
      `El aire que baja con la lluvia puede juntar ${n0(c.dcape)} J/kg (DCAPE)${hay ? `: ${['poco viento al llegar la tormenta', 'viento moderado al llegar la tormenta', 'puede haber ráfagas fuertes', 'puede haber ráfagas muy fuertes'][r]}` : ', pero sin energía para tormentas no pesa'}.`, hay ? med('dcape', c.dcape, 'DCAPE', 'J/kg') : undefined);
  }
  if (c.agua !== null) {
    const a = niv('agua', c.agua), v = c.media && Math.hypot(c.media.u, c.media.v), lentas = v !== null && v < 8 && a >= 2;
    pon('lluvia', 'Agua', ['poca', 'normal', 'mucha', 'muchísima'][a], a, `Hay ${n0(c.agua)} mm en toda la columna de aire.${a >= 2 ? ` Una tormenta puede descargar mucha lluvia${lentas ? ', y con poco viento en altura se movería lento: podría juntarse en un mismo lugar' : ' en poco tiempo'}.` : ''}`, med('agua', c.agua, 'Agua en la columna', 'mm'));
  }
  if (s) {
    const ns = nubes(c), dif = s.t - s.td;
    pon('humedad', 'Humedad', dif <= 3 ? 'muy húmedo abajo' : dif <= 10 ? 'húmedo abajo' : 'seco abajo', dif <= 3 ? 3 : dif <= 10 ? 2 : 0,
      `En el suelo había ${n1(s.t)} °C con ${n1(s.td)} °C de punto de rocío. ${ns.length ? `El aire casi saturado, donde suele haber nubes, estaba ${ns.slice(0, 3).map(([a, b]) => `${a < 0.05 ? 'desde el suelo' : `de ${n1(a)}`} a ${n1(b)} km`).join(' y ')}.` : 'No había capas gruesas de nubes.'}`);
  }
  return out;
}

export interface Resumen {
  texto: string;
  /** Ingredientes que había. */
  favor: string[];
  /** Lo que faltaba o frenaba. */
  contra: string[];
}
/** Lo de arriba, junto: qué ingredientes había, qué faltaba y qué da la suma. */
export function resumir(c: Cuentas, xs = analizar(c)): Resumen {
  const n = (id: TemaSondeo) => xs.find((x) => x.id === id)?.n, e = n('energia'), t = n('tapa') ?? (e && c.mas ? nivelDe('cin', c.mas.cin)?.n : undefined), o = n('organizacion'), g = n('giro'), h = n('humedad');
  const favor: string[] = [], contra: string[] = [];
  if (e !== undefined) e >= 2 ? favor.push('energía') : contra.push(e ? 'poca energía' : 'sin energía');
  if (h === 0) contra.push('aire seco abajo');
  else if (h) favor.push('humedad abajo');
  if (t === 0) favor.push('casi sin tapa');
  else if (t && t >= 2) contra.push('tapa fuerte');
  if (o !== undefined) o >= 2 ? favor.push('viento que cambia con la altura') : contra.push('viento parejo en altura');
  if (g && g >= 2) favor.push('rotación');
  const texto = e === undefined ? 'El globo no pasó los 300 hPa (unos 9 km): no se puede calcular la energía para tormentas.'
    : e === 0 ? 'Faltaba lo principal: a la hora del globo, el aire casi no tenía con qué armar tormentas.'
    : `${(t ?? 0) >= 2 ? 'Había con qué, pero la tapa lo frenaba: a esa hora costaba mucho que arranquen.' : t === 1 ? 'Hacía falta un empujón, calor o un frente, para que arranquen.' : 'Podían arrancar con poco.'} ${(o ?? 0) >= 2 ? (e >= 2 ? 'Si se forman, pueden organizarse, durar y ser fuertes.' : 'Si se forman, el viento ayuda a que se organicen, pero les falta energía para ser muy fuertes.') : 'Si se forman, lo más probable es que sean sueltas y duren poco.'}`;
  return { texto, favor, contra };
}
