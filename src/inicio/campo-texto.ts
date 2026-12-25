/** Incendios, sequía y agro: las cuentas y lo que se dice, sin pantalla. Todo sale de /api/campo (ver docs/campo.md). */
import type { ModeloCampo, PasoCampo, PuntoCampo } from '../../shared/campo.ts';
import { LLUVIA_UTIL } from '../../shared/campo.ts';
import { FWI_NIVEL, nivelFwi } from '../../shared/fwi.ts';
import { rumboA, type Escala } from './mapas-clima-texto.ts';

const HORA = 3600_000, DAY = 24 * HORA, AR = 3 * HORA;
export const COL_FWI = ['#4c9f70', '#b5c955', '#f2c230', '#f08a24', '#d8352a', '#a3174f', '#4a1470'];
export const ESCALA_FWI: Escala = { cortes: [52, 112, 213, 380, 500, 700], colores: COL_FWI, ley: [...FWI_NIVEL] };
export const ESCALA_SECO: Escala = { cortes: [5, 10, 20, 40, 60], colores: ['#0b7a86', '#4fb3a5', '#e8d9a0', '#e0a258', '#c4601f', '#7a2f10'], ley: ['Menos de 5 días', '5', '10', '20', '40', '60 o más'] };
export const mediana = (x: number[]) => { const s = [...x].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const diaDe = (t: number) => new Date(t - AR).toISOString().slice(0, 10);
export const horaDe = (t: number) => new Date(t - AR).getUTCHours();
const SEM = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
export const nombreDia = (d: string, now: number) => (d === diaDe(now) ? 'Hoy' : d === diaDe(now + DAY) ? 'Mañana' : `${SEM[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${Number(d.slice(8))}`);
/** A 2 metros, donde están las plantas y la gente, hay menos viento que a los 10 del modelo (FAO 56, ecuación 47). En km/h. */
export const viento2 = (p: PasoCampo) => Math.hypot(p.u, p.v) * 3.6 * 0.748;
export const viento10 = (p: PasoCampo) => Math.hypot(p.u, p.v) * 3.6;

/** Un día con todos los modelos: peligro del medio y el más alto. */
export interface DiaFwi { dia: string; v: number; hi: number; de: number }
export function fwiDias(p: PuntoCampo, now: number): DiaFwi[] {
  const m = new Map<string, number[]>();
  for (const x of p.modelos) for (const [d, v] of x.fwi) if (d >= diaDe(now)) m.set(d, [...(m.get(d) ?? []), v]);
  return [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(0, 7).map(([dia, vs]) => ({ dia, v: mediana(vs), hi: Math.max(...vs), de: vs.length }));
}
export const nivel = (v: number) => FWI_NIVEL[nivelFwi(v)];

/** Una hora de la tabla: en cuántos modelos se cumple, de cuántos que la tienen. */
export interface Celda { t: number; si: number; de: number }
export type Prueba = (p: PasoCampo, sigue: PasoCampo | undefined) => boolean;
export function tabla(ms: ModeloCampo[], ok: Prueba, now: number, dias = 5): { dia: string; c: (Celda | null)[] }[] {
  return Array.from({ length: dias }, (_, k) => {
    const dia = diaDe(now + k * DAY), base = Date.parse(`${dia}T03:00:00Z`);
    return {
      dia, c: Array.from({ length: 8 }, (_, j): Celda | null => {
        const t = base + j * 3 * HORA;
        if (t < now - 1.5 * HORA) return null;
        let si = 0, de = 0;
        for (const m of ms) { const i = m.pasos.findIndex((p) => p.t === t); if (i >= 0) { de++; if (ok(m.pasos[i], m.pasos[i + 1])) si++; } }
        return de ? { t, si, de } : null;
      }),
    };
  });
}
/** Regla 30-30-30: más de 30 °C, menos de 30 % de humedad y viento de más de 30 km/h. */
export const treinta: Prueba = (p) => p.te >= 30 && p.hu <= 30 && viento10(p) >= 30;
/** Dos de las tres: ya no hace falta mucho para que el fuego corra. */
export const casiTreinta: Prueba = (p) => p.mm < 0.5 && (p.te >= 30 ? 1 : 0) + (p.hu <= 30 ? 1 : 0) + (viento10(p) >= 30 ? 1 : 0) >= 2;

const RUMBO16 = (u: number, v: number) => rumboA([0, 0], [-u, -v]);
/** El próximo giro del viento de 90° o más en 6 h, con viento de 20 km/h o más después: lo que da vuelta un incendio. */
export function giro(ms: ModeloCampo[], now: number): { t: number; de: string; a: string; n: number; tot: number } | null {
  const g = ms.flatMap((m) => {
    const p = m.pasos.filter((q) => q.t >= now - HORA && q.t <= now + 3 * DAY);
    for (let i = 0; i < p.length; i++)
      for (let j = i + 1; j < p.length && p[j].t - p[i].t <= 6 * HORA; j++) {
        if (viento10(p[i]) < 10 || viento10(p[j]) < 20) continue;
        const cos = (p[i].u * p[j].u + p[i].v * p[j].v) / (Math.hypot(p[i].u, p[i].v) * Math.hypot(p[j].u, p[j].v));
        if (cos <= 0) return [{ t: p[j].t, de: RUMBO16(p[i].u, p[i].v), a: RUMBO16(p[j].u, p[j].v) }];
      }
    return [];
  }).sort((a, b) => a.t - b.t);
  // Dos modelos por lo menos, con medio día de diferencia como mucho.
  for (const x of g) { const n = g.filter((y) => Math.abs(y.t - x.t) <= 12 * HORA).length; if (n >= 2) return { ...x, n, tot: ms.length }; }
  return null;
}
/** Lluvia de los próximos `dias` en cada modelo que llega. */
export const lluviaQueViene = (p: PuntoCampo, now: number, dias = 7) => p.modelos.flatMap((m) => {
  const fin = m.pasos.at(-1)?.t ?? 0;
  if (fin < now + (dias - 1) * DAY) return [];
  return [{ nombre: m.nombre, mm: m.pasos.filter((q) => q.t > now && q.t <= now + dias * DAY).reduce((s, q) => s + q.mm, 0) }];
});
/** Días seguidos sin una lluvia que el suelo note. null: no hay historia. */
export function diasSeco(p: PuntoCampo): { n: number; tope: boolean } | null {
  const x = p.hist?.mm;
  if (!x?.length) return null;
  const k = x.findLastIndex((v) => v !== null && v >= LLUVIA_UTIL);
  return { n: x.length - 1 - k, tope: k < 0 };
}
/** Lo que falta para llegar a lo normal en 90 días, y cuánto de eso traen los modelos. */
export function falta(p: PuntoCampo, now: number): { mm: number; normal: number; llega: [number, number] | null } | null {
  const m = p.medida;
  if (!m || m.pct <= 0) return null;
  const normal = m.mm / (m.pct / 100), xs = lluviaQueViene(p, now).map((q) => q.mm);
  return { mm: Math.round(normal - m.mm), normal: Math.round(normal), llega: xs.length ? [Math.round(Math.min(...xs)), Math.round(Math.max(...xs))] : null };
}

/* ---------- agro ---------- */
export type IdCultivo = 'soja' | 'maiz' | 'trigo' | 'girasol' | 'pastura';
/** Coeficientes, largo de las etapas, raíces y cuánta agua puede sacar sin sufrir: FAO 56, tablas 11, 12 y 22. El período crítico, en días desde la siembra, es aproximado. */
export interface Cultivo { n: string; siembra: string; kc: [number, number, number]; et: [number, number, number, number]; raiz: [number, number]; p: number; critico: [number, number] | null; que: string }
export const CULTIVOS: Record<IdCultivo, Cultivo> = {
  soja: { n: 'Soja', siembra: '11-10', kc: [0.4, 1.15, 0.5], et: [20, 35, 60, 25], raiz: [0.3, 1.3], p: 0.5, critico: [70, 110], que: 'cuando llena los granos' },
  maiz: { n: 'Maíz', siembra: '10-01', kc: [0.3, 1.2, 0.6], et: [25, 40, 45, 30], raiz: [0.3, 1.5], p: 0.55, critico: [60, 90], que: 'alrededor de la floración' },
  trigo: { n: 'Trigo', siembra: '06-20', kc: [0.3, 1.15, 0.3], et: [30, 60, 50, 30], raiz: [0.3, 1.3], p: 0.55, critico: [95, 130], que: 'desde antes de espigar hasta que empieza a llenar' },
  girasol: { n: 'Girasol', siembra: '10-15', kc: [0.35, 1.1, 0.35], et: [25, 35, 45, 25], raiz: [0.3, 1.4], p: 0.45, critico: [55, 90], que: 'alrededor de la floración' },
  pastura: { n: 'Pastura', siembra: '', kc: [0.95, 0.95, 0.95], et: [0, 0, 365, 0], raiz: [0.9, 0.9], p: 0.6, critico: null, que: '' },
};
export const duracion = (c: Cultivo) => c.et.reduce((a, b) => a + b, 0);
/** Agua que guarda cada metro de suelo para las raíces (FAO 56, tabla 19). */
export const SUELOS = { franco: ['Franco o pesado', 160], arenoso: ['Arenoso', 80] } as const;
export type IdSuelo = keyof typeof SUELOS;
/** La siembra más común de esa zona, la última que ya pasó. */
export function siembraTipica(id: IdCultivo, now: number): string {
  const s = CULTIVOS[id].siembra, y = Number(diaDe(now).slice(0, 4));
  return `${y}-${s}` <= diaDe(now) ? `${y}-${s}` : `${y - 1}-${s}`;
}
export function kcDe(c: Cultivo, d: number): number {
  const [a, b, m, z] = c.et;
  if (d < 0) return 0.3;
  if (d < a) return c.kc[0];
  if (d < a + b) return c.kc[0] + ((c.kc[1] - c.kc[0]) * (d - a)) / b;
  if (d < a + b + m) return c.kc[1];
  return c.kc[1] + ((c.kc[2] - c.kc[1]) * Math.min(1, (d - a - b - m) / Math.max(1, z)));
}
const raizDe = (c: Cultivo, d: number) => c.raiz[0] + (c.raiz[1] - c.raiz[0]) * Math.min(1, Math.max(0, d) / Math.max(1, c.et[0] + c.et[1]));
/** Evapotranspiración de referencia de Hargreaves (FAO 56, ecuaciones 21 a 25 y 52), en mm por día. */
export function et0(tn: number, tx: number, lat: number, dia: string): number {
  const j = Math.round((Date.parse(dia) - Date.parse(`${dia.slice(0, 4)}-01-01`)) / DAY) + 1, f = (lat * Math.PI) / 180, w = (2 * Math.PI * j) / 365, dr = 1 + 0.033 * Math.cos(w), de = 0.409 * Math.sin(w - 1.39);
  const ws = Math.acos(Math.max(-1, Math.min(1, -Math.tan(f) * Math.tan(de)))), ra = ((24 * 60) / Math.PI) * 0.082 * dr * (ws * Math.sin(f) * Math.sin(de) + Math.cos(f) * Math.cos(de) * Math.sin(ws));
  return Math.max(0, 0.0023 * ((tn + tx) / 2 + 17.8) * Math.sqrt(Math.max(0, tx - tn)) * 0.408 * ra);
}
export interface DiaModelo { dia: string; tn: number; tx: number; mm: number }
/** Los días enteros que vienen en un modelo. */
export function diasDe(m: ModeloCampo, now: number): DiaModelo[] {
  const g = new Map<string, PasoCampo[]>();
  // El paso de las 0 h trae la lluvia de la noche anterior.
  for (const p of m.pasos) { const d = diaDe(p.t - 1); g.set(d, [...(g.get(d) ?? []), p]); }
  return [...g].filter(([d, ps]) => d >= diaDe(now) && ps.reduce((s, p) => s + p.dt, 0) >= 21).map(([dia, ps]) => ({ dia, tn: Math.min(...ps.map((p) => p.te)), tx: Math.max(...ps.map((p) => p.te)), mm: ps.reduce((s, p) => s + p.mm, 0) }));
}
export interface Balance {
  /** Reserva de agua en % de lo que entra, día por día; termina ayer. */
  antes: [string, number][];
  /** Lo que viene con cada modelo. */
  viene: { nombre: string; x: [string, number][] }[];
  /** Con menos de esto (%), la planta empieza a sufrir. */
  corte: number;
  /** Días que aguanta sin lluvia desde hoy. 0: ya le falta. null: más de 60. */
  aguanta: number | null;
  /** Días desde la siembra. */
  edad: number;
  /** De qué día viene la edad (para el pie). */
  critico: 'antes' | 'ahora' | 'pasado' | null;
}
/** Balance de agua de FAO 56 (capítulo 8): entra la lluvia, sale lo que usa la planta; si se llena, el resto se pierde. */
export function balance(p: PuntoCampo, id: IdCultivo, siembra: string, suelo: IdSuelo, lat: number, now: number): Balance | null {
  const h = p.hist, c = CULTIVOS[id], cap = SUELOS[suelo][1];
  if (!h || h.mm.length < 30) return null;
  const edadEn = (d: string) => (id === 'pastura' ? 100 : Math.round((Date.parse(d) - Date.parse(siembra)) / DAY));
  // La lluvia calculada se corrige con la medida de los últimos 90 días, sin pasarse.
  const suma = h.mm.slice(-90).reduce<number>((s, v) => s + (v ?? 0), 0), f = p.medida && suma > 20 ? Math.max(0.5, Math.min(2, p.medida.mm / suma)) : 1;
  let fal = cap * raizDe(c, edadEn(h.desde)) * 0.4;
  const paso = (d: string, tn: number, tx: number, mm: number, w: number) => {
    const e = edadEn(d), tot = cap * raizDe(c, e), antes = cap * raizDe(c, e - 1), seca = w + (tot - antes) * 0.3, et = et0(tn, tx, lat, d) * kcDe(c, e), queda = tot - seca, util = tot * (1 - c.p);
    // Con poca agua, la planta la usa más despacio.
    const ks = queda >= util ? 1 : Math.max(0, queda / util);
    return Math.min(tot, Math.max(0, seca + et * ks - mm));
  };
  const pct = (d: string, w: number) => Math.round(100 * (1 - w / (cap * raizDe(c, edadEn(d)))));
  const antes: [string, number][] = [];
  let ult: [number, number] = [15, 28];
  h.mm.forEach((mm, k) => {
    const d = diaDe(Date.parse(h.desde) + k * DAY + 12 * HORA), tn = h.tn[k] ?? ult[0], tx = h.tx[k] ?? ult[1];
    ult = [tn, tx];
    fal = paso(d, tn, tx, (mm ?? 0) * f, fal);
    antes.push([d, pct(d, fal)]);
  });
  const viene = p.modelos.map((m) => { let w = fal; return { nombre: m.nombre, x: diasDe(m, now).map((q): [string, number] => { w = paso(q.dia, q.tn, q.tx, q.mm, w); return [q.dia, pct(q.dia, w)]; }) }; }).filter((m) => m.x.length);
  const corte = Math.round(100 * (1 - c.p)), prox = p.modelos.flatMap((m) => diasDe(m, now)), tn = prox.length ? mediana(prox.map((q) => q.tn)) : ult[0], tx = prox.length ? mediana(prox.map((q) => q.tx)) : ult[1];
  let w = fal, aguanta: number | null = null;
  for (let k = 0; k <= 60; k++) {
    const d = diaDe(now + k * DAY);
    if (100 * (1 - w / (cap * raizDe(c, edadEn(d)))) < corte) { aguanta = k; break; }
    w = paso(d, tn, tx, 0, w);
  }
  const edad = edadEn(diaDe(now)), cr = c.critico;
  return { antes, viene, corte, aguanta, edad, critico: !cr ? null : edad < cr[0] ? 'antes' : edad <= cr[1] ? 'ahora' : 'pasado' };
}

/** Bulbo húmedo de Stull (2011). */
const tw = (t: number, h: number) => { const r = Math.min(99, Math.max(5, h)); return t * Math.atan(0.151977 * Math.sqrt(r + 8.313659)) + Math.atan(t + r) - Math.atan(r - 1.676331) + 0.00391838 * r ** 1.5 * Math.atan(0.023101 * r) - 4.686035; };
export const deltaT = (p: PasoCampo) => p.te - tw(p.te, p.hu);
/** Pulverizar: Delta T de 2 a 8, viento de 4 a 15 km/h a la altura del cultivo y sin lluvia en ese rato ni en el siguiente. */
export const pulverizar: Prueba = (p, s) => { const d = deltaT(p), v = viento2(p); return d >= 2 && d <= 8 && v >= 4 && v <= 15 && p.mm < 0.2 && (s?.mm ?? 0) < 0.2; };
/** Cosechar: seco, sin rocío y sin lluvia. El corte de humedad es criterio de Nubento. */
export const cosechar: Prueba = (p, s) => p.hu <= 60 && p.mm < 0.2 && (s?.mm ?? 0) < 0.2;
/** Índice de temperatura y humedad para vacas (Thom, 1959; niveles del índice de seguridad del ganado, LCI 1970). */
export const ith = (t: number, h: number) => 0.8 * t + (h / 100) * (t - 14.4) + 46.4;
export const ITH_NIVEL = ['Sin problemas', 'Alerta', 'Peligro', 'Emergencia'] as const;
export const COL_ITH = ['#4c9f70', '#f2c230', '#f08a24', '#d8352a'];
export const nivelIth = (v: number) => [75, 79, 84].filter((c) => v >= c).length;
export interface DiaAgro { dia: string; mm: number[]; ith: number; alivio: boolean; tn: number; hoja: number; de: number }
/** Día por día, el valor del medio entre los modelos. */
export function diasAgro(p: PuntoCampo, now: number): DiaAgro[] {
  const g = new Map<string, { mm: number; hi: number; lo: number; tn: number; hoja: number }[]>();
  for (const m of p.modelos)
    for (const d of diasDe(m, now)) {
      const ps = m.pasos.filter((q) => diaDe(q.t - 1) === d.dia), x = ps.map((q) => ith(q.te, q.hu));
      g.set(d.dia, [...(g.get(d.dia) ?? []), { mm: d.mm, hi: Math.max(...x), lo: Math.min(...x), tn: d.tn, hoja: ps.filter((q) => q.hu >= 90 || q.mm >= 0.2).reduce((s, q) => s + q.dt, 0) }]);
    }
  return [...g].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(0, 7).map(([dia, xs]) => ({ dia, mm: xs.map((x) => x.mm), ith: mediana(xs.map((x) => x.hi)), alivio: mediana(xs.map((x) => x.lo)) < 72, tn: mediana(xs.map((x) => x.tn)), hoja: mediana(xs.map((x) => x.hoja)), de: xs.length }));
}
/** En el abrigo, a 1,5 m, 3 °C ya puede ser helada en el pasto. */
export const helada = (tn: number) => (tn <= 0 ? 'Helada' : tn <= 3 ? 'Posible en el suelo' : '');
