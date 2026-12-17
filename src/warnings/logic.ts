/** Lógica pura de avisos (sin DOM ni mapa): testeable en Node. */
import type { WarningFeature, WarningLevel } from '../../shared/warnings.ts';

export const TZ = 'America/Argentina/Buenos_Aires';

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

export interface WarningGroup {
  key: string;
  kind: WarningFeature['properties']['kind'];
  event: string;
  level: WarningLevel;
  onset: string | null;
  expires: string | null;
  description: string;
  instruction: string;
  web: string | null;
  features: WarningFeature[];
  bbox: [number, number, number, number] | null;
}

/** Agrupa zonas que son "el mismo aviso" (mismo fenómeno, nivel, período y texto). */
export function groupWarnings(features: WarningFeature[]): WarningGroup[] {
  const map = new Map<string, WarningGroup>();
  for (const f of features) {
    const p = f.properties;
    const key = [p.kind, p.event, p.level, p.onset, p.expires, p.description].join('|');
    let g = map.get(key);
    if (!g) {
      g = {
        key,
        kind: p.kind,
        event: p.event,
        level: p.level,
        onset: p.onset,
        expires: p.expires,
        description: p.description,
        instruction: p.instruction,
        web: p.web,
        features: [],
        bbox: null,
      };
      map.set(key, g);
    }
    g.features.push(f);
    g.bbox = mergeBbox(g.bbox, featureBbox(f));
  }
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

export function featureBbox(f: WarningFeature): BBox | null {
  let b: BBox | null = null;
  for (const r of rings(f)) for (const [x, y] of r) b = b ? [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)] : [x, y, x, y];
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

/** Tipo de ACP según el fenómeno: el SMN emite ACP por tormentas fuertes y por tormentas severas. */
export const acpType = (event: string): 'severas' | 'fuertes' => (/sever/i.test(event) ? 'severas' : 'fuertes');

/**
 * ACP que se superponen con otro más nuevo (el SMN emite uno nuevo cuando la tormenta avanza y el anterior
 * sigue vigente hasta vencer). Devuelve los ids de los más viejos. Superposición por caja: es aproximada.
 */
export function olderAcpIds(features: WarningFeature[]): Set<string> {
  const acp = features.filter((f) => f.properties.kind === 'acp').map((f) => ({ f, b: featureBbox(f), t: Date.parse(f.properties.sent) }));
  const out = new Set<string>();
  for (const a of acp)
    for (const b of acp)
      if (a !== b && a.b && b.b && b.t > a.t && a.b[0] < b.b[2] && b.b[0] < a.b[2] && a.b[1] < b.b[3] && b.b[1] < a.b[3]) out.add(a.f.properties.id);
  return out;
}
