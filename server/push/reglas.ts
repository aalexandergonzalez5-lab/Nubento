/**
 * Cuándo y qué avisar a cada persona (sin red ni estado global: se prueba solo). La regla de fondo: avisar poco. Una
 * notificación tiene que decir algo que la persona no sabía y que le toca a ella.
 *
 * - Avisos del SMN y de los países vecinos que tocan su punto: uno por fenómeno. Se repite solo si sube de nivel, o si
 *   al día siguiente hay otro. Las actualizaciones del mismo aviso no suenan. Varias alertas juntas van en un aviso.
 * - Tormentas: un hilo por persona (seguimiento.ts): viene, ya llega, y cómo terminó. Solo si el camino de la tormenta
 *   pasa por su zona. Lo que puede traer sale de lo observado de ESA tormenta: rayos (GLM), tope (ABI) y, si un radar
 *   del OHMC la cubre, el núcleo más fuerte y el granizo que estima Nubento.
 * - Rayos a 16 km o menos (alcance del rayo según el Servicio Meteorológico de EE.UU.) solo si no hay ya un aviso de
 *   tormenta que lo diga, y el «ya pasó» a los 30 min sin rayos (regla del mismo servicio), sin sonido.
 * - Resumen de la mañana (de 8 a 12, hora argentina, una vez por día, sin sonido) del potencial de tormentas de hoy
 *   según ECMWF, GFS e ICON: solo si algún modelo da SHIP mayor a 1 o cortante de supercelda con inestabilidad
 *   (umbrales del SPC), o si al menos 2 modelos dan lluvia con inestabilidad (criterio propio, shared/modelos.ts).
 * - Ríos: solo a quien está a 3 km o menos de la orilla y tiene a 25 km o menos una estación que llega a su nivel de
 *   alerta o de evacuación, o que el INA prevé que llegue. Se repite solo si sube de nivel.
 * - Medido cerca: una estación oficial a pocos km mide una ráfaga muy fuerte o mucha lluvia (medido.ts). Si en la misma
 *   vuelta sale el aviso de la tormenta o un ACP, va adentro de ese y no aparte.
 * Las distancias, los tiempos y el «2 modelos» son elecciones de Nubento, no umbrales científicos.
 */
import type { WarningFeature } from '../../shared/warnings.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import type { StormCore } from '../../shared/radar.ts';
import { SAFE_WAIT_MIN, type NearLightning } from '../../shared/rayos.ts';
import { cambioTexto, esActual, esRioDeLaPlata, metros, rioTexto, type EstacionRio } from '../../shared/rios.ts';
import type { PushPayload, PushPrefs } from '../../shared/avisos-push.ts';
import { LEVEL_ORDER, activeAt, warningsAtPoint } from '../../src/warnings/logic.ts';
import { fenomenoDe } from '../../src/warnings/fenomeno.ts';
import { medidoNuevo, type MemoriaMedido } from './medido.ts';
import type { EstacionMeteo } from '../../shared/estaciones.ts';
import { LLEGA_KM, seguir, type Amenaza, type MemoriaTormenta } from './seguimiento.ts';
import { CHANCE_TEXT, dayLevel, dayProbs, KT_MS, LEVEL_TEXT, type Chance, type ModelsPointResponse } from '../../shared/modelos.ts';

export const STORM_ETA_MIN = 90;
const STORM_LOOK_KM = 150;
/** Que la tormenta vaya hacia el punto: rumbo a menos de 45° de la línea que los une. */
/** «Tu zona»: el camino de la tormenta pasa a esta distancia o menos de vos. */
export const ZONE_KM = 10;

/** Lo que se recuerda de cada persona para no repetir avisos. */
export interface PushMemory {
  /** Mensajes CAP ya avisados → hasta cuándo recordarlos (ms). */
  caps: Record<string, number>;
  /** Avisos oficiales: tipo → nivel ya avisado, cuándo y hasta cuándo sigue en pie. */
  avisos?: Record<string, { n: number; t: number; hasta: number }>;
  /** La tormenta que se está siguiendo para esta persona. */
  tormenta?: MemoriaTormenta;
  /** Hubo rayos cerca y todavía no se avisó que pasaron 30 min. */
  rayo: { since: number } | null;
  /** Cuándo salió el último aviso de rayo suelto. */
  rayoT?: number;
  /** Último día (AAAA-MM-DD, hora argentina) en que se miró el resumen de los modelos. */
  resumen?: string | null;
  /** La persona tocó «Silenciar»: hasta cuándo no se le manda nada. */
  silencio?: number;
  /** Ríos avisados: estación → nivel más alto avisado (1: solo previsto) y cuándo. */
  rios?: Record<string, { e: number; t: number }>;
  /** Ráfagas y lluvias medidas ya avisadas. */
  medido?: MemoriaMedido;
}

export const emptyMemory = (): PushMemory => ({ caps: {}, rayo: null, resumen: null });

const SUMMARY_FROM_H = 8;
const SUMMARY_TO_H = 12;
const arNow = (now: number) => new Date(now - 3 * 3600_000);
const arDate = (now: number) => arNow(now).toISOString().slice(0, 10);

/** ¿Toca mirar el resumen de los modelos ahora? (de 8 a 12 y todavía no hoy). */
export function wantsSummary(mem: PushMemory, now: number) {
  const h = arNow(now).getUTCHours();
  return h >= SUMMARY_FROM_H && h < SUMMARY_TO_H && mem.resumen !== arDate(now);
}

const fmt = (x: number, d = 0) => x.toFixed(d).replace('.', ',');

/**
 * El resumen del día para el celu, o null si no hay nada para avisar. Arriba lo de mayor potencial; después una
 * línea por peligro con la probabilidad (cuántos modelos lo muestran, ver dayProbs) y el valor de acuerdo entre modelos.
 */
export function summaryPayload(r: ModelsPointResponse, date: string, url: string, place?: string | null): PushPayload | null {
  const ds = r.models.flatMap((m) => m.days.filter((x) => x.date === date));
  if (!ds.length) return null;
  const { level, wet } = dayLevel(ds);
  // Se avisa con ambiente para tormentas fuertes, o si al menos 2 modelos dan tormentas.
  if (level < 2 && wet < 2) return null;
  const k = dayProbs(ds);
  const cd = k.cd;
  const icon = level >= 3 ? '⛈️' : level === 2 ? '🌩️' : '🌦️';
  const title = `${icon} ${place ? `${place} hoy` : 'Hoy'}: ${LEVEL_TEXT[level].toLowerCase()}`;
  const pr = (c: Chance) => CHANCE_TEXT[c].toLowerCase();
  const kmh = cd.windex === null ? null : Math.round(cd.windex * KT_MS * 3.6);
  const rows: { c: Chance; name: string; extra?: string }[] = [
    { c: k.hail.c, name: 'Granizo grande' },
    { c: k.sgust.c, name: 'Ráfagas de tormenta', extra: kmh ? ` · hasta ≈${kmh} km/h` : '' },
    { c: k.sup.c, name: 'Superceldas' },
    { c: k.gust.c, name: 'Viento fuerte' },
  ]
    .filter((x) => x.c > 0)
    .sort((a, b) => b.c - a.c);
  // Corto: los riesgos en una línea, la hora y un consejo. El detalle queda en la web.
  const risks = [`tormentas (${pr(k.storm.c)})`, ...rows.map((x) => `${x.name.toLowerCase()} (${pr(x.c)})`)];
  const lines = [`Riesgos: ${risks.join(' · ')}.`];
  const extra: string[] = [];
  if (wet && cd.peakHour !== null) extra.push(`Más probable cerca de las ${cd.peakHour} h`);
  if (cd.precip !== null && cd.precip >= 0.5) extra.push(`lluvia ≈${fmt(cd.precip, cd.precip < 10 ? 1 : 0)} mm`);
  if (extra.length) lines.push(`${extra.join(' · ')}.`);
  const kinds: TipKind[] = k.hail.c >= 2 ? ['granizo', 'rayos'] : k.sgust.c >= 2 || k.gust.c >= 2 ? ['viento', 'rayos'] : ['rayos'];
  lines.push(tipFor(kinds, Date.parse(date) / 86_400_000));
  lines.push('Pronóstico, no observación. Tocá para ver el detalle.');
  void kmh;
  return { title, body: lines.join('\n'), tag: 'resumen-modelos', url, silent: true };
}

const R = 6371;
const rad = Math.PI / 180;
export function distKm(lon1: number, lat1: number, lon2: number, lat2: number) {
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
/** Rumbo (grados desde el norte, sentido horario) de A hacia B. */
export function bearing(lon1: number, lat1: number, lon2: number, lat2: number) {
  const y = Math.sin((lon2 - lon1) * rad) * Math.cos(lat2 * rad);
  const x = Math.cos(lat1 * rad) * Math.sin(lat2 * rad) - Math.sin(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lon2 - lon1) * rad);
  return ((Math.atan2(y, x) / rad) + 360) % 360;
}
const RUMBOS = ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
export const rumbo = (deg: number) => RUMBOS[Math.round(deg / 45) % 8];

/** Distancia del punto al borde de la nube (0 si está adentro), en km. Plano local: alcanza a estas distancias. */
export function distToHull(lon: number, lat: number, hull: [number, number][], cx: number, cy: number): number {
  if (hull.length < 3) return distKm(lon, lat, cx, cy);
  const k = Math.cos(lat * rad) * 111.32;
  const P = hull.map(([x, y]) => [(x - lon) * k, (y - lat) * 110.57] as const);
  let inside = false, best = Infinity;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i], [xj, yj] = P[j];
    if (yi > 0 !== yj > 0 && 0 < ((xj - xi) * (0 - yi)) / (yj - yi) + xi) inside = !inside;
    const dx = xj - xi, dy = yj - yi;
    const t = Math.max(0, Math.min(1, -(xi * dx + yi * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(xi + t * dx, yi + t * dy));
  }
  return inside ? 0 : best;
}

const hora = (ms: number) => new Date(ms).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires', hour12: false });

export interface StormHit {
  s: SatStorm;
  km: number;
  /** Minutos que tardaría en llegar siguiendo igual (null: no viene hacia acá o no se sabe). */
  eta: number | null;
  /** Desde dónde viene (rumbo del punto a la tormenta). */
  from: number;
}

/** Tormentas que importan para un punto. */
export function stormsFor(storms: SatStorm[], lon: number, lat: number, only: PushPrefs['tormentas']): StormHit[] {
  if (only === 'no') return [];
  const out: StormHit[] = [];
  for (const s of storms) {
    if (only === 'fuertes' && !s.signals.length) continue;
    if (Math.abs(s.cy - lat) > 2 || Math.abs(s.cx - lon) > 2.5) continue;
    const km = distToHull(lon, lat, s.hull, s.cx, s.cy);
    if (km > STORM_LOOK_KM) continue;
    // Seguimiento: se proyecta la tormenta (su ancho) hacia donde va. Llega a tu zona si su camino pasa a
    // ZONE_KM o menos de vos; si no, es una tormenta cerca que no llega. Criterio de Nubento.
    let eta: number | null = null;
    if (km > 0 && s.motion && s.motion.kmh >= 10) {
      const dc = distKm(s.cx, s.cy, lon, lat);
      const diff = Math.abs(((bearing(s.cx, s.cy, lon, lat) - s.motion.heading + 540) % 360) - 180) * rad;
      const along = dc * Math.cos(diff);
      const cross = Math.abs(dc * Math.sin(diff));
      const half = Math.sqrt(Math.max(0, s.areaKm2) / Math.PI);
      if (along > 0 && cross <= half + ZONE_KM) eta = Math.max(1, Math.round((km / s.motion.kmh) * 60 * (dc / Math.max(1, along))));
    }
    // Encima, o en camino a tu zona. Una que está cerca y va para otro lado no es para avisar.
    if (km <= 1 || (eta !== null && eta <= STORM_ETA_MIN)) out.push({ s, km, eta, from: bearing(lon, lat, s.cx, s.cy) });
  }
  return out.sort((a, b) => (a.eta ?? 0) - (b.eta ?? 0) || b.s.signals.length - a.s.signals.length);
}

/** Un núcleo del radar (OHMC, /tops-cores) con la hora del volumen, para sumarlo al aviso de una tormenta. */
export interface NearCore {
  core: StormCore;
  radar: string;
  time: string;
}

/**
 * Núcleos del radar adentro de la nube fría (o a 10 km del borde), del último volumen de cada radar y de hace 40 min
 * o menos (los volúmenes 3D del OHMC llegan con unos 20-30 min de demora).
 */
export const CORE_IN_KM = 10;
const CORE_MAX_AGE_MS = 40 * 60_000;

export function coresIn(h: StormHit, cores: NearCore[] | null | undefined, now: number): NearCore[] {
  if (!cores) return [];
  const last = new Map<string, string>();
  for (const c of cores) if (c.time > (last.get(c.radar) ?? '')) last.set(c.radar, c.time);
  return cores.filter(
    (c) => c.time === last.get(c.radar) && now - Date.parse(c.time) <= CORE_MAX_AGE_MS && distToHull(c.core.lon, c.core.lat, h.s.hull, h.s.cx, h.s.cy) <= CORE_IN_KM,
  );
}

export const QUICK_DBZ = 45;
/** Rayos recientes a esta distancia para buscar un núcleo de radar que recién nace. */
export const QUICK_KM = 40;

/** El núcleo de radar más fuerte cerca, si hay rayos recientes cerca (ver «aviso rápido» en check). */
export function quickRadarStorm(x: Pick<CheckInput, 'now' | 'lon' | 'lat' | 'near' | 'cores'>): { c: NearCore; km: number; dbz: number } | null {
  const ray = x.near?.nearest;
  if (!ray || ray.km > QUICK_KM || ray.minAgo > 15 || !x.cores) return null;
  const last = new Map<string, string>();
  for (const c of x.cores) if (c.time > (last.get(c.radar) ?? '')) last.set(c.radar, c.time);
  let best: { c: NearCore; km: number; dbz: number } | null = null;
  for (const c of x.cores) {
    if (c.time !== last.get(c.radar) || x.now - Date.parse(c.time) > CORE_MAX_AGE_MS) continue;
    const dbz = c.core.maxDbz ?? c.core.dbz;
    if (dbz < QUICK_DBZ) continue;
    const dy = (c.core.lat - x.lat) * 111.2;
    const dx = (c.core.lon - x.lon) * 111.2 * Math.cos((x.lat * Math.PI) / 180);
    const km = Math.hypot(dx, dy);
    // Los rayos tienen que estar cerca de ese núcleo (no de otra tormenta).
    const ry = (ray.lat - c.core.lat) * 111.2;
    const rx = (ray.lon - c.core.lon) * 111.2 * Math.cos((x.lat * Math.PI) / 180);
    if (km > QUICK_KM || Math.hypot(rx, ry) > 25) continue;
    if (!best || dbz > best.dbz) best = { c, km, dbz };
  }
  return best;
}

/** Tormenta que recién nace, vista por radar y rayos: solo cuenta si ya está a 15 km (todavía no se sabe adónde va). */
export function amenazaRapida(q: { c: NearCore; km: number; dbz: number }, x: { lon: number; lat: number }): Amenaza {
  const fuerte = q.dbz >= 55;
  return {
    id: null,
    km: q.km,
    eta: null,
    fuerte,
    que: fuerte ? 'tormenta fuerte' : 'tormenta',
    donde: `A ${Math.round(q.km)} km al ${rumbo(bearing(x.lon, x.lat, q.c.core.lon, q.c.core.lat))}`,
    riesgos: ['⚡ rayos', ...(q.dbz >= 50 ? ['🌧️ lluvia fuerte'] : []), ...(fuerte ? ['🧊 posible granizo'] : [])].join(' · '),
    consejo: tipFor(fuerte ? ['granizo', 'rayos'] : ['rayos'], Math.round(q.km)),
  };
}

/**
 * Lo que puede traer una tormenta, con lo que se OBSERVA de ella: rayos y tope por satélite (GOES-19), núcleo por radar
 * (OHMC) y el granizo que estima Nubento con esos datos. Lo más peligroso primero, en palabras.
 */
export function amenazaDe(h: StormHit, cores: NearCore[] = []): Amenaza {
  const { s } = h;
  const maxOf = (f: (c: StormCore) => number | null | undefined) => {
    let best: number | null = null;
    for (const { core } of cores) {
      const v = f(core);
      if (v !== null && v !== undefined && Number.isFinite(v) && (best === null || v > best)) best = v;
    }
    return best;
  };
  const dbz = maxOf((c) => c.maxDbz ?? c.dbz);
  const poh = maxOf((c) => c.hail?.poh);
  const mesh = maxOf((c) => c.hail?.mesh);
  const hailC: Chance = poh === null ? 0 : poh >= 0.7 ? 3 : poh >= 0.4 ? 2 : poh >= 0.1 ? 1 : 0;
  const fuerte = s.signals.length >= 2 || hailC >= 2;
  const risks: string[] = [];
  if (hailC >= 1) risks.push(`🧊 granizo${mesh !== null && mesh >= 5 ? ` ${hailSize(mesh)}` : ''}, prob. ${CHANCE_TEXT[hailC].toLowerCase()}`);
  else if (s.signals.includes('ot')) risks.push('🧊 posible granizo');
  risks.push(s.signals.includes('salto') ? '⚡ rayos en aumento' : s.perMin >= 10 ? '⚡ muchos rayos' : '⚡ rayos');
  if (dbz !== null && dbz >= 50) risks.push('🌧️ lluvia fuerte');
  if (fuerte) risks.push('💨 ráfagas');
  const kind: TipKind[] = hailC >= 2 ? ['granizo'] : hailC >= 1 ? ['granizo', 'rayos'] : dbz !== null && dbz >= 50 ? ['rayos', 'lluvia'] : ['rayos'];
  return { id: s.id, km: h.km, eta: h.eta, fuerte, que: fuerte ? 'tormenta fuerte' : 'tormenta', donde: `A ${Math.round(h.km)} km al ${rumbo(h.from)}`, riesgos: risks.join(' · '), consejo: tipFor(kind, s.id) };
}

/**
 * Tamaño del granizo en palabras (sin números), con objetos de referencia como la tabla de tamaños del Servicio
 * Meteorológico de EE.UU. (NWS): 2,5 cm (moneda grande) ya es granizo severo; 4,4 cm, pelota de golf; 6,4 cm, de tenis.
 */
export function hailSize(mm: number): string {
  if (mm < 10) return 'chico (arveja)';
  if (mm < 20) return '(garbanzo)';
  if (mm < 30) return '(nuez)';
  if (mm < 40) return 'grande (ping-pong)';
  if (mm < 55) return 'grande (pelota de golf)';
  if (mm < 80) return 'muy grande (pelota de tenis)';
  return 'gigante (pomelo)';
}

export type TipKind = 'granizo' | 'rayos' | 'lluvia' | 'viento' | 'calor' | 'frio';
/** Consejos cortos (los de siempre de Defensa Civil y el SMN). */
const TIPS: Record<TipKind, string[]> = {
  granizo: ['🚗 Guardá el auto bajo techo.', '🚗 Si podés, mové el auto a un garaje o cubrilo.', '🪟 Alejate de ventanas y claraboyas.'],
  rayos: ['🏠 Si estás afuera, buscá un techo cerrado cerca. Debajo de árboles NO.', '⚡ Salí del agua y de lugares abiertos.', '🏠 Quedate adentro hasta 30 min después del último trueno.'],
  lluvia: ['🚫 No cruces calles inundadas, ni a pie ni en auto.', '🧹 Revisá que las rejillas y canaletas no estén tapadas.'],
  viento: ['🪴 Entrá macetas y cosas sueltas del balcón o el patio.', '🌳 No te quedes debajo de árboles ni carteles.'],
  calor: ['💧 Tomá agua seguido, aunque no tengas sed.', '☀️ Evitá el sol de 11 a 17 h.'],
  frio: ['🧥 Abrigate en capas.', '🔥 Si usás estufa, ventilá el ambiente.'],
};
export function tipFor(kinds: TipKind[], seed: number): string {
  const k = kinds[Math.abs(seed) % kinds.length]!;
  const list = TIPS[k];
  return list[Math.abs(Math.floor(seed / kinds.length)) % list.length]!;
}

/** El SMN escribe muchas cosas en mayúsculas: se pasan a oración para que se lean mejor en el celu. */
export function calm(t: string) {
  const letters = t.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '');
  if (!letters || letters !== letters.toUpperCase()) return t;
  const low = t.toLowerCase();
  return low.replace(/(^|[.:]\s+)(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
}

/** Nombres de lugares en mayúsculas → «Mar Chiquita», «Partido de la Costa». */
export function placeCase(t: string) {
  const letters = t.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '');
  if (!letters || letters !== letters.toUpperCase()) return t;
  return t.toLowerCase().replace(/\p{L}+/gu, (w, i: number) => (i > 0 && /^(de|del|la|las|los|y|el)$/.test(w) ? w : w[0].toUpperCase() + w.slice(1)));
}

const PAIS_NOMBRE = { UY: 'Uruguay', PY: 'Paraguay', BR: 'Brasil', CL: 'Chile' } as const;
const LEVEL_TXT: Record<string, string> = { amarillo: 'amarilla', naranja: 'naranja', rojo: 'roja' };

export function warningPayload(f: WarningFeature, update: boolean, url: string): PushPayload {
  const p = f.properties;
  const acp = p.kind === 'acp';
  const event = calm(p.event);
  const until = p.expires ? ` hasta las ${hora(Date.parse(p.expires))}` : '';
  const from = p.onset && Date.parse(p.onset) > Date.now() ? ` desde las ${hora(Date.parse(p.onset))}` : '';
  const title = acp
    ? `🚨 ACP del SMN: ${event.toLowerCase()}${update ? ' (actualizado)' : ''}`
    : `⚠️ Alerta ${LEVEL_TXT[p.level] ?? ''} ${p.organismo ? `de ${p.organismo}${p.pais ? ` (${PAIS_NOMBRE[p.pais]})` : ''}` : 'del SMN'}: ${event.toLowerCase()}${update ? ' (actualizada)' : ''}`.replace(/\s+/g, ' ');
  const desc = calm((p.description || p.headline || '').replace(/\s+/g, ' ').trim());
  const area = placeCase(p.areaName ?? '').replace(/[.\s]+$/, '');
  const when = `${from}${until}`.trim();
  const short = desc.length > 150 ? `${desc.slice(0, 147).replace(/\s+\S*$/, '')}…` : desc;
  const ev = `${p.event} ${desc}`.toLowerCase();
  const kinds: TipKind[] = [];
  if (/granizo/.test(ev)) kinds.push('granizo');
  if (/tormenta|rayo|el[eé]ctric/.test(ev)) kinds.push('rayos');
  if (/lluvia|precipitaci/.test(ev)) kinds.push('lluvia');
  if (/viento|r[aá]faga|zonda/.test(ev)) kinds.push('viento');
  if (/calor|temperatura.*alta/.test(ev)) kinds.push('calor');
  if (/fr[ií]o|nieve|helada/.test(ev)) kinds.push('frio');
  const tip = kinds.length ? tipFor(kinds, Date.parse(p.expires ?? '') || 0) : '';
  const head = [area, when].filter(Boolean).join(' · ');
  // Los riesgos que nombra el SMN, en una línea; si no nombra ninguno conocido, su texto cortito.
  const rk: [RegExp, string][] = [[/granizo/, '🧊 granizo'], [/el[eé]ctric|rayo/, '⚡ rayos'], [/r[aá]faga|viento/, '💨 ráfagas'], [/lluvia|agua|precipitaci/, '🌧️ lluvia'], [/nieve/, 'nieve'], [/helada/, 'heladas'], [/calor|temperatura.*alta/, 'calor extremo'], [/niebla/, 'niebla'], [/humo/, 'humo'], [/polvo/, 'polvo en suspensión']];
  const found = rk.filter(([re]) => re.test(ev)).map(([, t]) => t);
  const what = found.length ? found.join(' · ') : short && `${short.replace(/[.…\s]+$/, '')}${short.endsWith('…') ? '…' : '.'}`;
  const body = [[head && `📍 ${head}`, what].filter(Boolean).join(' · '), tip].filter(Boolean).join('\n');
  return { title, body, tag: `${p.pais ?? 'smn'}-${p.kind}`, url, important: acp || p.level === 'rojo', silent: !acp && p.level === 'amarillo' };
}

export interface CheckInput {
  now: number;
  lon: number;
  lat: number;
  prefs: PushPrefs;
  features: WarningFeature[];
  storms: SatStorm[] | null;
  near: NearLightning | null;
  /** Núcleos del radar cerca del punto (solo si hay una tormenta para avisar). */
  cores?: NearCore[] | null;
  /** Solo cuando toca el resumen de la mañana (ver wantsSummary). */
  modelos?: ModelsPointResponse | null;
  /** Estaciones meteorológicas oficiales. */
  estaciones?: EstacionMeteo[];
  /** Altura de los ríos. */
  rios?: EstacionRio[];
  /** Km a la orilla más cercana (Infinity: lejos). null: no se pudo saber. */
  orillaKm?: number | null;
  url: string;
}

export const RIO_KM = 25;
/** A esta distancia o menos de la orilla se avisan las crecidas. */
export const ORILLA_KM = 3;

const cap1 = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function riosPayload(es: { e: EstacionRio; previsto: boolean }[], url: string): PushPayload {
  const { e, previsto } = es[0];
  const plata = esRioDeLaPlata(e);
  const alto = e.estado === 3;
  const nivel = alto ? (e.pais === 'BR' ? 'inundación' : 'evacuación') : 'alerta';
  const title = previsto
    ? `🌊 ${plata ? 'Posible sudestada' : 'Crecida prevista'}: ${e.nombre} llegaría a nivel de alerta`
    : `${alto ? '🚨' : '🌊'} ${plata ? 'Río de la Plata crecido' : 'Río crecido'}: ${e.nombre}, en nivel de ${nivel}`;
  const ref = alto ? e.evac : e.alerta;
  const datos = `📍 ${e.rio ? cap1(rioTexto(e.rio)) : e.nombre}${e.h !== null ? `: ${metros(e.h)}` : ''}${ref !== null ? ` (${nivel}: ${metros(ref)})` : ''}${e.d24 !== null ? ` · ${cambioTexto(e.d24)} en 24 h` : ''}`;
  const pr = e.pr && (previsto || (e.h !== null && e.pr.max > e.h)) ? `📈 Llegaría a ${metros(e.pr.max)} ${cuando(Date.parse(e.pr.t))} (INA)` : '';
  const otras = es.length > 1 ? `También: ${es.slice(1, 4).map((x) => x.e.nombre).join(', ')}.` : '';
  return {
    title,
    body: [datos, pr, otras, '⚠️ Alejate de la costa y hacele caso a Defensa Civil.'].filter(Boolean).join('\n'),
    tag: `rio-${e.id}`,
    url,
    important: alto,
  };
}

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const cuando = (t: number) => {
  const d = arNow(t);
  // Los pronósticos diarios vienen a las 00:00: ahí la hora no dice nada.
  const h = hora(t);
  return `el ${DIAS[d.getUTCDay()]} ${d.getUTCDate()}${h === '00:00' ? '' : ` a las ${h}`}`;
};

type RioNuevo = { e: EstacionRio; previsto: boolean; km: number };
/** 3 evacuación · 2 alerta · 1 solo previsto · 0 nada. */
const nivelRio = (e: EstacionRio) => (e.estado !== null && e.estado >= 2 ? e.estado : e.estado !== null && e.pr?.alerta ? 1 : 0);
const estacionesCerca = (x: Pick<CheckInput, 'now' | 'lon' | 'lat' | 'rios'>) =>
  (x.rios ?? [])
    .filter((e) => e.lon !== null && e.lat !== null && esActual(e, x.now))
    .map((e) => ({ e, km: distKm(x.lon, x.lat, e.lon!, e.lat!) }))
    .filter((r) => r.km <= RIO_KM);

/** ¿Hay una crecida cerca por la que valga la pena averiguar a cuánto está del agua? */
export const hayRioCerca = (x: Pick<CheckInput, 'now' | 'lon' | 'lat' | 'rios'>) => estacionesCerca(x).some((r) => nivelRio(r.e) > 0);

/**
 * Ríos para avisar ahora; actualiza la memoria. Un hilo por persona: que otra estación de la misma crecida llegue al
 * nivel que ya se avisó no es novedad.
 */
export function riosNuevos(mem: PushMemory, x: Pick<CheckInput, 'now' | 'lon' | 'lat' | 'rios' | 'orillaKm'>): RioNuevo[] {
  if (x.orillaKm === null || x.orillaKm === undefined || x.orillaKm > ORILLA_KM) return [];
  const m = (mem.rios ??= {});
  const cerca = estacionesCerca(x);
  for (const { e } of cerca) {
    const prev = m[e.id];
    if (!prev || e.estado === null) continue;
    // Se anota cada 12 h (no en cada vuelta) para no guardar de más.
    if (nivelRio(e)) {
      if (x.now - prev.t > 12 * 3600_000) prev.t = x.now;
    } else if (x.now - prev.t > 36 * 3600_000) delete m[e.id];
  }
  const avisado = Math.max(0, ...Object.values(m).map((v) => v.e));
  const out: RioNuevo[] = [];
  for (const { e, km } of cerca) {
    const n = nivelRio(e);
    if (!n || (m[e.id]?.e ?? 0) >= n) continue;
    m[e.id] = { e: n, t: x.now };
    if (n > avisado) out.push({ e, previsto: n === 1, km });
  }
  return out.sort((a, b) => Number(a.previsto) - Number(b.previsto) || (b.e.estado ?? 0) - (a.e.estado ?? 0) || a.km - b.km);
}

/** Avisos oficiales nuevos para la persona; actualiza la memoria. */
function oficiales(mem: PushMemory, x: CheckInput): PushPayload[] {
  const av = (mem.avisos ??= {});
  for (const [k, v] of Object.entries(av)) if (v.hasta < x.now) delete av[k];
  const here = warningsAtPoint(x.features, x.lon, x.lat).filter((f) => {
    const p = f.properties;
    if (p.kind === 'acp' ? !x.prefs.acp : !x.prefs.alertas) return false;
    // ACP: vigente ahora. Alertas: vigente o por empezar.
    return p.kind === 'acp' ? activeAt(f, x.now) : !p.expires || Date.parse(p.expires) > x.now;
  });
  const nivel = (f: WarningFeature) => (f.properties.kind === 'acp' ? (/sever/i.test(f.properties.event) ? 2 : 1) : LEVEL_ORDER[f.properties.level]);
  const clave = (f: WarningFeature) => `${f.properties.kind}:${f.properties.pais ?? 'AR'}:${fenomenoDe(f.properties.event)}`;
  const nuevos: WarningFeature[] = [];
  // El más grave de cada tipo primero: los demás del mismo tipo ya quedan dichos.
  for (const f of here.sort((a, b) => nivel(b) - nivel(a) || Date.parse(a.properties.onset ?? '') - Date.parse(b.properties.onset ?? ''))) {
    const p = f.properties;
    const hasta = p.expires ? Date.parse(p.expires) : x.now + 24 * 3600_000;
    const visto = !!mem.caps[p.capId];
    mem.caps[p.capId] = hasta + 3600_000;
    const k = clave(f), prev = av[k];
    // Los ACP duran 1 a 2 h y se encadenan: el siguiente de la misma tormenta no es novedad por media hora más.
    const fin = hasta + (p.kind === 'acp' ? 30 * 60_000 : 0);
    if (prev && nivel(f) <= prev.n && (p.kind === 'acp' || x.now - prev.t < 24 * 3600_000)) {
      if (fin > prev.hasta) prev.hasta = fin;
      continue;
    }
    if (visto) {
      // Ya avisado antes (por ejemplo, con otra versión de estas reglas): se anota sin mandar.
      av[k] = { n: Math.max(nivel(f), prev?.n ?? 0), t: prev?.t ?? x.now, hasta: Math.max(fin, prev?.hasta ?? 0) };
      continue;
    }
    av[k] = { n: nivel(f), t: x.now, hasta: Math.max(fin, prev?.hasta ?? 0) };
    nuevos.push(f);
  }
  const out: PushPayload[] = [];
  const acp = nuevos.filter((f) => f.properties.kind === 'acp');
  if (acp.length) out.push(warningPayload(acp[0], false, x.url));
  // Varias alertas nuevas a la vez (tormenta, viento, lluvia): un solo aviso con la más grave y las otras en una línea.
  const al = nuevos.filter((f) => f.properties.kind !== 'acp');
  if (al.length) {
    const p = warningPayload(al[0], false, x.url);
    if (al.length > 1) p.body = `${p.body.split('\n')[0]}\nTambién: ${al.slice(1, 4).map((f) => `${calm(f.properties.event).toLowerCase()}${LEVEL_TXT[f.properties.level] ? ` (${LEVEL_TXT[f.properties.level]})` : ''}`).join(', ')}`;
    out.push(p);
  }
  return out;
}

/** Los avisos para una persona ahora; actualiza su memoria. */
export function check(mem: PushMemory, x: CheckInput): PushPayload[] {
  // Olvidar lo vencido.
  for (const [k, until] of Object.entries(mem.caps)) if (until < x.now) delete mem.caps[k];
  delete (mem as { storms?: unknown }).storms; // formato viejo

  // ---- avisos oficiales ----
  const out = oficiales(mem, x);

  // ---- tormentas ----
  const tor = (mem.tormenta ??= {});
  if (x.prefs.tormentas !== 'no') {
    // «Solo fuertes» decide si empieza el seguimiento; una vez avisada, se la sigue aunque afloje.
    const avisada = (tor.hilo?.e ?? 0) > 0;
    const hits = x.storms ? stormsFor(x.storms, x.lon, x.lat, avisada ? 'todas' : x.prefs.tormentas) : [];
    const am = hits.map((h) => amenazaDe(h, coresIn(h, x.cores, x.now)));
    // La que llega primero; si hay una fuerte en camino, esa.
    let a = am.find((y) => y.fuerte) ?? am[0] ?? null;
    if (!a) {
      const q = quickRadarStorm(x);
      if (q && q.km <= LLEGA_KM && (avisada || x.prefs.tormentas === 'todas' || q.dbz >= 55)) a = amenazaRapida(q, x);
    }
    const p = seguir(tor, a, x);
    // Un ACP recién salido habla de lo mismo: va todo en ese aviso.
    const acp = out.find((o) => o.tag.endsWith('-acp'));
    if (p && acp && !p.silent) acp.body = `${acp.body.split('\n')[0]}\n⏱️ ${tor.hilo?.e === 2 ? 'Ya llega a tu zona' : `Llega a tu zona ${/≈\S+/.exec(p.title)?.[0] ?? ''}`.trim()}`;
    else if (p) out.push(p);
  } else mem.tormenta = {};

  // ---- medido por una estación oficial ----
  if (x.prefs.medido) {
    const m = medidoNuevo((mem.medido ??= {}), x);
    const junto = m && out.find((o) => !o.silent && (o.tag === 'tormenta' || o.tag.endsWith('-acp')));
    if (junto) {
      junto.body += `\n${m.title}`;
      junto.important ||= m.important;
    } else if (m) out.push(m);
  }

  // ---- rayos ----
  // Con una tormenta ya avisada (o que recién terminó), el rayo no agrega nada: ese hilo ya lo cuenta.
  const hilo = mem.tormenta?.hilo;
  const enTormenta = (hilo?.e ?? 0) > 0 || (!!mem.tormenta?.fin && x.now - mem.tormenta.fin.t < 60 * 60_000);
  if (x.prefs.rayos && x.near?.complete) {
    const w = x.near.within;
    if (enTormenta) mem.rayo = null;
    else if (w && w.lastMin < 5 && !mem.rayo && x.now - (mem.rayoT ?? 0) > 3 * 3600_000) {
      mem.rayo = { since: x.now };
      mem.rayoT = x.now;
      out.push({
        title: `⚡ Rayo a ${Math.round(x.near.nearest?.km ?? w.km)} km de vos`,
        body: `Si estás afuera, buscá un lugar cerrado. Te avisamos cuando pasen ${SAFE_WAIT_MIN} min sin rayos.`,
        tag: 'tormenta',
        url: x.url,
      });
    } else if (!w && mem.rayo) {
      mem.rayo = null;
      out.push({ title: '✅ 30 min sin rayos cerca', body: `Si volvés a escuchar truenos, adentro de nuevo.`, tag: 'tormenta', url: x.url, silent: true });
    }
  }

  // ---- ríos ----
  // Salen como mucho 3 avisos por vuelta: si ya está completa, los ríos (que cambian en horas) quedan para la próxima.
  if (x.prefs.rios && x.rios?.length && out.length < 3) {
    const nuevos = riosNuevos(mem, x);
    if (nuevos.length) out.push(riosPayload(nuevos, x.url));
  }

  // ---- resumen de la mañana ----
  if (x.prefs.resumen && x.modelos && wantsSummary(mem, x.now)) {
    const date = arDate(x.now);
    // Se marca el día solo si los modelos ya tienen datos para hoy (si no, se vuelve a mirar en la próxima vuelta).
    if (x.modelos.models.some((m) => m.days.some((d) => d.date === date))) {
      mem.resumen = date;
      const p = summaryPayload(x.modelos, date, x.url);
      if (p) out.push(p);
    }
  }
  return out;
}
