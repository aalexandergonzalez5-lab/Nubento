/** Lógica pura de avisos (sin DOM ni mapa): testeable en Node. */
import type { PaisVecino, WarningFeature, WarningLevel } from '../../shared/warnings.ts';

export const TZ = 'America/Argentina/Buenos_Aires';

export type Pais = 'AR' | PaisVecino;
export const PAISES: Record<Pais, { nombre: string; bandera: string }> = {
  AR: { nombre: 'Argentina', bandera: '🇦🇷' },
  UY: { nombre: 'Uruguay', bandera: '🇺🇾' },
  PY: { nombre: 'Paraguay', bandera: '🇵🇾' },
  BR: { nombre: 'Brasil', bandera: '🇧🇷' },
  CL: { nombre: 'Chile', bandera: '🇨🇱' },
};

export const LEVEL_ORDER: Record<WarningLevel, number> = { desconocido: 0, amarillo: 1, naranja: 2, rojo: 3 };

export const LEVEL_LABEL: Record<WarningLevel, string> = {
  amarillo: 'Amarilla',
  naranja: 'Naranja',
  rojo: 'Roja',
  desconocido: 'Nivel no informado',
};

const ms = (iso: string | null, fallback: number) => (iso ? Date.parse(iso) : fallback);

/** ¿El aviso está vigente en el instante t? (onset ≤ t < expires) */
export function activeAt(f: WarningFeature, t: number): boolean {
  const on = ms(f.properties.onset, -Infinity);
  const ex = ms(f.properties.expires, Infinity);
  return on <= t && t < ex;
}

/** ¿Sigue en pie (vigente ahora o por empezar)? Para ver todos los días juntos. */
export function notExpired(f: WarningFeature, now: number): boolean {
  return ms(f.properties.expires, Infinity) > now;
}

export interface TimeOption {
  /** null = "ahora" (se reevalúa en cada actualización) */
  t: number | null;
  label: string;
}

/**
 * Momentos seleccionables: "Ahora" + cada inicio futuro de algún aviso.
 * Las alertas del SMN vienen en bloques (p. ej. 09, 15, 21 h), así que esto
 * genera pocas opciones y cada una cambia lo que se ve.
 */
export function timeOptions(features: WarningFeature[], now: number): TimeOption[] {
  const starts = new Set<number>();
  for (const f of features) {
    const on = ms(f.properties.onset, NaN);
    if (Number.isFinite(on) && on > now) starts.add(on);
  }
  return [
    { t: null, label: 'Ahora' },
    ...[...starts].sort((a, b) => a - b).map((t) => ({ t, label: shortWhen(t, now) })),
  ];
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-AR', { timeZone: TZ, ...opts });
const fDay = fmt({ year: 'numeric', month: '2-digit', day: '2-digit' });
const fWeekday = fmt({ weekday: 'short' });
const fHour = fmt({ hour: '2-digit', minute: '2-digit', hour12: false });

function dayDiff(t: number, now: number): number {
  // Diferencia de días calendario en hora argentina (UTC-3 fijo, sin horario de verano desde 2009).
  const d = (x: number) => Math.floor((x - 3 * 3600_000) / 86400_000);
  return d(t) - d(now);
}

function dayWord(t: number, now: number): string {
  const dd = dayDiff(t, now);
  if (dd === 0) return 'hoy';
  if (dd === 1) return 'mañana';
  if (dd === -1) return 'ayer';
  return fWeekday.format(t).replace('.', '') + ' ' + fDay.format(t).slice(0, 5);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const DAY_MS = 86400_000;
const ART_MS = 3 * 3600_000;
/** Medianoche (hora argentina) del día de t. */
export const dayStartOf = (t: number) => Math.floor((t - ART_MS) / DAY_MS) * DAY_MS + ART_MS;

/** ¿El aviso toca el día que empieza en `dayStart` (de 00:00 a 24:00, hora argentina) y sigue en pie? */
export function onDay(f: WarningFeature, dayStart: number, now: number): boolean {
  const on = ms(f.properties.onset, -Infinity);
  const ex = ms(f.properties.expires, Infinity);
  return on < dayStart + DAY_MS && ex > dayStart && ex > now;
}

/** Días con alertas, desde hoy: "Hoy jue 17", "Mañana vie 18", "Sáb 19". t = medianoche de ese día. */
export function dayOptions(features: WarningFeature[], now: number): TimeOption[] {
  const today = dayStartOf(now);
  let last = today;
  for (const f of features) {
    const ex = ms(f.properties.expires, NaN);
    // Un aviso que termina justo a medianoche (23:59:59 o 00:00) no cuenta para el día siguiente.
    if (Number.isFinite(ex) && ex > now) last = Math.max(last, dayStartOf(ex - 1000));
  }
  const out: TimeOption[] = [];
  for (let d = today; d <= last && out.length < 7; d += DAY_MS) {
    if (!features.some((f) => onDay(f, d, now))) continue;
    const wd = fWeekday.format(d + 12 * 3600_000).replace('.', '');
    const num = Number(fDay.format(d + 12 * 3600_000).slice(0, 2));
    const dd = dayDiff(d, now);
    out.push({ t: d, label: dd === 0 ? `Hoy ${wd} ${num}` : dd === 1 ? `Mañana ${wd} ${num}` : `${cap(wd)} ${num}` });
  }
  return out;
}

/** "Hoy 21:00", "Mañana 09:00", "Vie 19/12 15:00" */
export function shortWhen(t: number, now: number): string {
  return `${cap(dayWord(t, now))} ${fHour.format(t)}`;
}

/** Rango legible: "hoy 15:00 → mañana 02:59" */
export function rangeText(onset: string | null, expires: string | null, now: number): string {
  const a = onset ? `${dayWord(Date.parse(onset), now)} ${fHour.format(Date.parse(onset))}` : 'ya vigente';
  const b = expires ? `${dayWord(Date.parse(expires), now)} ${fHour.format(Date.parse(expires))}` : 'sin fin informado';
  return `${a} → ${b}`;
}

export function relativeAgo(iso: string | null, now: number): string {
  if (!iso) return 'nunca';
  const m = Math.round((now - Date.parse(iso)) / 60000);
  if (m < 1) return 'recién';
  if (m < 60) return `hace ${m} min`;
  return `hace ${Math.round(m / 60)} h`;
}

export interface WarningPeriod {
  onset: string | null;
  expires: string | null;
  features: WarningFeature[];
}

export interface WarningGroup {
  key: string;
  /** País de los avisos del grupo ('AR' = SMN). */
  pais: Pais;
  kind: WarningFeature['properties']['kind'];
  event: string;
  level: WarningLevel;
  /** Inicio más temprano y fin más tardío de sus períodos. */
  onset: string | null;
  expires: string | null;
  /** Una alerta puede cubrir zonas con distinto horario ("mañana 09 a 21" y "mañana 09 a vie 03"). */
  periods: WarningPeriod[];
  description: string;
  instruction: string;
  web: string | null;
  features: WarningFeature[];
  bbox: [number, number, number, number] | null;
}

// El SMN a veces pone como inicio la hora de emisión (20:58:32) en vez de la del bloque (21:00): se compara por hora
// redondeada para que la misma alerta no se parta.
const hourOf = (iso: string | null) => (iso ? Math.round(Date.parse(iso) / 3600_000) : '');

/**
 * Clave de grupo. Alertas: mismo fenómeno y nivel = una tarjeta (con sus horarios adentro). ACP: cada aviso emitido
 * es uno (sus polígonos comparten el identificador del CAP).
 */
export function groupKey(p: WarningFeature['properties']): string {
  return p.kind === 'acp' ? ['acp', p.capId.split('#')[0] || p.id].join('|') : [p.kind, p.pais ?? 'AR', p.event, p.level].join('|');
}

/** Agrupa zonas que son "el mismo aviso". */
export function groupWarnings(features: WarningFeature[]): WarningGroup[] {
  const map = new Map<string, WarningGroup>();
  for (const f of features) {
    const p = f.properties;
    const key = groupKey(p);
    let g = map.get(key);
    if (!g) {
      g = {
        key,
        pais: p.pais ?? 'AR',
        kind: p.kind,
        event: p.event,
        level: p.level,
        onset: p.onset,
        expires: p.expires,
        periods: [],
        description: p.description,
        instruction: p.instruction,
        web: p.web,
        features: [],
        bbox: null,
      };
      map.set(key, g);
    }
    if (p.onset && (!g.onset || Date.parse(p.onset) < Date.parse(g.onset))) g.onset = p.onset;
    if (g.expires && (!p.expires || Date.parse(p.expires) > Date.parse(g.expires))) g.expires = p.expires;
    let per = g.periods.find((x) => hourOf(x.onset) === hourOf(p.onset) && x.expires === p.expires);
    if (!per) g.periods.push((per = { onset: p.onset, expires: p.expires, features: [] }));
    if (p.onset && per.onset && Date.parse(p.onset) < Date.parse(per.onset)) per.onset = p.onset;
    per.features.push(f);
    g.features.push(f);
    g.bbox = mergeBbox(g.bbox, featureBbox(f));
  }
  for (const g of map.values()) g.periods.sort((a, b) => ms(a.onset, 0) - ms(b.onset, 0) || ms(a.expires, Infinity) - ms(b.expires, Infinity));
  return [...map.values()].sort(
    (a, b) =>
      (a.kind === 'acp' ? 0 : 1) - (b.kind === 'acp' ? 0 : 1) ||
      LEVEL_ORDER[b.level] - LEVEL_ORDER[a.level] ||
      ms(a.onset, 0) - ms(b.onset, 0) ||
      a.event.localeCompare(b.event),
  );
}

type BBox = [number, number, number, number];

function rings(f: WarningFeature): number[][][] {
  const g = f.geometry;
  if (!g) return [];
  return g.type === 'Polygon' ? [(g.coordinates as number[][][])[0]] : (g.coordinates as number[][][][]).map((p) => p[0]);
}

/** Se pregunta a cada rato y el contorno de un aviso no cambia: se calcula una vez. */
const cajas = new WeakMap<object, BBox | null>();
export function featureBbox(f: WarningFeature): BBox | null {
  const g = f.geometry as object | null;
  if (!g) return null;
  if (cajas.has(g)) return cajas.get(g)!;
  let b: BBox | null = null;
  for (const r of rings(f)) for (const [x, y] of r) b = b ? [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)] : [x, y, x, y];
  cajas.set(g, b);
  return b;
}

function mergeBbox(a: BBox | null, b: BBox | null): BBox | null {
  if (!a) return b;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

/** Ray casting. Los anillos CAP son simples (sin huecos). */
export function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function warningsAtPoint(features: WarningFeature[], lon: number, lat: number): WarningFeature[] {
  return features.filter((f) => {
    const b = featureBbox(f);
    if (!b || lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) return false;
    return rings(f).some((r) => pointInRing(lon, lat, r));
  });
}

export function maxLevel(features: WarningFeature[]): WarningLevel | null {
  let best: WarningLevel | null = null;
  for (const f of features) if (!best || LEVEL_ORDER[f.properties.level] > LEVEL_ORDER[best]) best = f.properties.level;
  return best;
}

// ---------------- textos de las tarjetas ----------------

/** Fin de vigencia redondeado: el SMN usa "02:59:59" para decir "hasta las 03:00". */
export function endMs(iso: string): number {
  const t = Date.parse(iso);
  return new Date(t).getUTCSeconds() === 59 ? t + 1000 : t;
}

/** "mañana 03:00" (sin mayúscula). */
export function whenWord(t: number, now: number): string {
  return `${dayWord(t, now)} ${fHour.format(t)}`;
}

/** "en 38 min", "en 1 h 20 min". */
export function inText(t: number, now: number): string {
  const m = Math.max(0, Math.round((t - now) / 60000));
  if (m < 60) return `en ${m} min`;
  const h = Math.floor(m / 60);
  return `en ${h} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

const SMALL = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e']);
const titleCase = (s: string) =>
  s
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');

/** "TORMENTAS FUERTES" → "Tormentas fuertes". */
export const sentenceCase = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : s);

/**
 * Zona de un ACP tal como la escribe el SMN, legible:
 * "MENDOZA: LA PAZ - SAN RAFAEL. SAN LUIS: JUAN M.  DE PUEYRREDON." →
 * ["Mendoza: La Paz, San Rafael", "San Luis: Juan M. de Pueyrredon"].
 */
export function formatAreaDesc(desc: string): string[] {
  return desc
    .split(/\.\s+(?=[A-ZÁÉÍÓÚÑ ]+:)|\.\s*$/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const [prov, rest] = p.split(/:\s*/, 2);
      if (rest === undefined) return titleCase(p);
      return `${titleCase(prov)}: ${rest.split(/\s+-\s+/).map(titleCase).join(', ')}`;
    });
}

/** Tipo de ACP según el fenómeno: severo ("tormentas severas") o el resto (tormentas fuertes, lluvias, etc.). */
export const acpType = (event: string): 'severas' | 'fuertes' => (/sever/i.test(event) ? 'severas' : 'fuertes');

/** Departamentos de un ACP ("SAN LUIS: JUAN M.  DE PUEYRREDON" → "San Luis|Juan M. de Pueyrredon"). */
export function acpDepartments(desc: string): string[] {
  const out: string[] = [];
  for (const part of formatAreaDesc(desc)) {
    const [prov, rest] = part.split(/:\s*/, 2);
    if (rest === undefined) continue;
    for (const d of rest.split(/,\s*/)) out.push(`${prov}|${d}`);
  }
  return out;
}

export interface AcpRelation {
  /** Todos sus departamentos están en ACP más nuevos: es el anterior (sigue vigente hasta vencer). */
  replaced: boolean;
  /** Departamentos que también están en un ACP más nuevo ("Juan M. de Pueyrredon"). */
  shared: string[];
  /** Emisión del ACP más nuevo que los repite. */
  newerSent: string | null;
}

/**
 * Relación de cada ACP con los más nuevos. El SMN emite uno nuevo cuando la tormenta avanza y el anterior sigue
 * vigente hasta vencer: se compara por departamentos (lo que dice el SMN), no por la forma del polígono, porque dos
 * ACP vecinos se tocan sin ser el mismo. Sin departamentos se usa la caja del polígono (aproximado).
 */
export function acpRelations(features: WarningFeature[]): Map<string, AcpRelation> {
  const acp = features
    .filter((f) => f.properties.kind === 'acp')
    .map((f) => {
      const names = acpDepartments(f.properties.areaDesc);
      return { f, names, d: names.map((x) => x.toLowerCase()), b: featureBbox(f), t: Date.parse(f.properties.sent) };
    });
  const out = new Map<string, AcpRelation>();
  for (const a of acp) {
    const newer = acp.filter((b) => b !== a && b.t > a.t);
    if (!newer.length) continue;
    if (a.d.length && newer.every((b) => b.d.length)) {
      const covered = new Set(newer.flatMap((b) => b.d));
      const idx = a.d.map((x, i) => (covered.has(x) ? i : -1)).filter((i) => i >= 0);
      const shared = idx.map((i) => a.d[i]);
      if (!shared.length) continue;
      const by = newer.filter((b) => b.d.some((x) => shared.includes(x))).sort((x, y) => y.t - x.t)[0];
      out.set(a.f.properties.id, {
        replaced: shared.length === a.d.length,
        shared: idx.map((i) => a.names[i].split('|')[1]),
        newerSent: by.f.properties.sent,
      });
    } else {
      const by = newer.find((b) => a.b && b.b && a.b[0] < b.b[2] && b.b[0] < a.b[2] && a.b[1] < b.b[3] && b.b[1] < a.b[3]);
      if (by) out.set(a.f.properties.id, { replaced: true, shared: [], newerSent: by.f.properties.sent });
    }
  }
  return out;
}

/** Ids de los ACP reemplazados por completo por otros más nuevos (se dibujan atenuados). */
export function olderAcpIds(features: WarningFeature[]): Set<string> {
  return new Set([...acpRelations(features)].filter(([, r]) => r.replaced).map(([id]) => id));
}
