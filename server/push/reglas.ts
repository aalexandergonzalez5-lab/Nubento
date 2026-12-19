/**
 * Cuándo y qué avisar a cada persona (sin red ni estado global: se prueba solo).
 *
 * - ACP y alertas del SMN que tocan su punto: una vez por mensaje CAP (una actualización es un mensaje nuevo).
 * - Tormentas del satélite (nube fría con rayos, server/providers/goes/tormentas.ts): si la nube está a 40 km o menos,
 *   o si se mueve hacia el punto y llegaría en 90 min o menos siguiendo igual. Se vuelve a avisar si suma señales de
 *   tormenta severa o se acerca a la mitad de la distancia; si no, como mucho una vez por hora por tormenta.
 *   El aviso trae lo observado de ESA tormenta: rayos por minuto, salto de rayos y megarrayos (GLM), tope frío y si
 *   sobresale (ABI), y, si un radar del OHMC la cubre, el núcleo más fuerte, la altura del tope y el granizo que estima
 *   Nubento con esos datos (último volumen, núcleos adentro de la nube o a 10 km del borde).
 * - Rayos a 16 km o menos (alcance del rayo según el Servicio Meteorológico de EE.UU.) y, cuando pasan 30 min sin
 *   rayos a esa distancia, el aviso de que ya pasó (la regla de los 30 min del mismo servicio).
 * - Resumen de la mañana (de 8 a 12, hora argentina, una vez por día) del potencial de tormentas de hoy según ECMWF,
 *   GFS e ICON: solo si algún modelo da SHIP mayor a 1 o cortante de supercelda con inestabilidad (umbrales del SPC),
 *   o si al menos 2 modelos dan lluvia con inestabilidad (criterio propio, shared/modelos.ts).
 * Las distancias de 40 km y 90 min, y el «2 modelos», son elecciones de Nubento, no umbrales científicos.
 */
import type { WarningFeature } from '../../shared/warnings.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import type { StormCore } from '../../shared/radar.ts';
import { SAFE_KM, SAFE_WAIT_MIN, type NearLightning } from '../../shared/rayos.ts';
import type { PushPayload, PushPrefs } from '../../shared/avisos-push.ts';
import { activeAt, warningsAtPoint } from '../../src/warnings/logic.ts';
import { CHANCE_TEXT, dayLevel, dayProbs, KT_MS, LEVEL_TEXT, type Chance, type ModelsPointResponse } from '../../shared/modelos.ts';

export const STORM_NEAR_KM = 40;
export const STORM_ETA_MIN = 90;
const STORM_LOOK_KM = 150;
const STORM_REPEAT_MS = 60 * 60_000;
/** Que la tormenta vaya hacia el punto: rumbo a menos de 45° de la línea que los une. */
const APPROACH_DEG = 45;

/** Lo que se recuerda de cada persona para no repetir avisos. */
export interface PushMemory {
  /** Mensajes CAP ya avisados → hasta cuándo recordarlos (ms). */
  caps: Record<string, number>;
  /** Tormentas avisadas: id → cuándo, a qué distancia y con cuántas señales. */
  storms: Record<string, { t: number; km: number; ns: number }>;
  /** Hubo rayos cerca y todavía no se avisó que pasaron 30 min. */
  rayo: { since: number } | null;
  /** Último día (AAAA-MM-DD, hora argentina) en que se miró el resumen de los modelos. */
  resumen?: string | null;
}

export const emptyMemory = (): PushMemory => ({ caps: {}, storms: {}, rayo: null, resumen: null });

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
/** Cuadraditos de color por probabilidad (la «tablita» del aviso): 🟨 baja, 🟧 media, 🟥 alta. */
const bar = (c: Chance) => (['⬜⬜⬜', '🟨⬜⬜', '🟧🟧⬜', '🟥🟥🟥'] as const)[c];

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
  const top = rows[0];
  const lines = [
    ...(top && top.c >= 2 ? [`Mayor potencial: ${top.name.toUpperCase()}, PROB. ${pr(top.c).toUpperCase()}`] : []),
    `${bar(k.storm.c)} Tormentas: prob. ${pr(k.storm.c)}`,
    ...rows.map((x) => `${bar(x.c)} ${x.name}: prob. ${pr(x.c)}${x.extra ?? ''}`),
  ];
  const extra: string[] = [];
  if (cd.precip !== null && cd.precip >= 0.5) extra.push(`Lluvia ≈${fmt(cd.precip, cd.precip < 10 ? 1 : 0)} mm`);
  if (wet && cd.peakHour !== null) extra.push(`más energía cerca de las ${cd.peakHour} h`);
  if (extra.length) lines.push(extra.join(' · '));
  lines.push(`Pronóstico de ${ds.length} modelos (no observación). Tocá para ver el detalle.`);
  return { title, body: lines.join('\n'), tag: 'resumen-modelos', url };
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

const n1 = (x: number) => x.toLocaleString('es-AR', { maximumFractionDigits: x < 10 ? 1 : 0 });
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
    let eta: number | null = null;
    if (km > 0 && s.motion && s.motion.kmh >= 10) {
      const diff = Math.abs(((bearing(s.cx, s.cy, lon, lat) - s.motion.heading + 540) % 360) - 180);
      if (diff <= APPROACH_DEG) eta = Math.round((km / (s.motion.kmh * Math.cos(diff * rad))) * 60);
    }
    if (km <= STORM_NEAR_KM || (eta !== null && eta <= STORM_ETA_MIN)) out.push({ s, km, eta, from: bearing(lon, lat, s.cx, s.cy) });
  }
  return out.sort((a, b) => b.s.signals.length - a.s.signals.length || a.km - b.km);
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

/**
 * El aviso de una tormenta que está cerca o viene hacia vos, con lo que se OBSERVA de ella: rayos y tope por satélite
 * (GOES-19), núcleo y tope por radar (OHMC) y el granizo que estima Nubento con esos datos. Arriba, lo más peligroso.
 */
export const QUICK_DBZ = 45;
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

export function quickPayload(q: { c: NearCore; km: number; dbz: number }, url: string): PushPayload {
  const top = q.c.core.topM !== null ? ` · tope ${n1(q.c.core.topM / 1000)} km` : '';
  return {
    title: `⛈️ Tormenta formándose a ${Math.round(q.km)} km`,
    body: `📡 Núcleo de ${Math.round(q.dbz)} dBZ${top} (radar ${q.c.radar}) con ⚡ rayos cerca. El satélite todavía no la ve como tormenta fuerte: aviso temprano de Nubento (radar + rayos).`,
    tag: `nubento-rapida-${q.c.radar}`,
    url,
    important: q.dbz >= 55,
  };
}

export function stormPayload(h: StormHit, url: string, cores: NearCore[] = []): PushPayload {
  const { s } = h;
  const ns = s.signals.length;
  // Lo más fuerte del radar dentro de esta tormenta.
  const maxOf = (f: (c: StormCore) => number | null | undefined) => {
    let best: number | null = null;
    for (const { core } of cores) {
      const v = f(core);
      if (v !== null && v !== undefined && Number.isFinite(v) && (best === null || v > best)) best = v;
    }
    return best;
  };
  const dbz = maxOf((c) => c.maxDbz ?? c.dbz);
  const topKm = maxOf((c) => (c.topM === null ? null : c.topM / 1000));
  const poh = maxOf((c) => c.hail?.poh);
  const mesh = maxOf((c) => c.hail?.mesh);
  const radars = [...new Set(cores.map((c) => c.radar))];
  const radarAt = cores.length ? hora(Math.min(...cores.map((c) => Date.parse(c.time)))) : '';

  const hailC: Chance = poh === null ? 0 : poh >= 0.7 ? 3 : poh >= 0.4 ? 2 : poh >= 0.1 ? 1 : 0;
  const strong = ns >= 2 || hailC >= 2;
  const what = s.big ? 'Sistema de tormentas' : strong || ns ? 'Tormenta fuerte' : 'Tormenta';
  const where = h.km === 0 ? 'encima tuyo' : `a ${Math.round(h.km)} km al ${rumbo(h.from)}`;
  const when = h.eta !== null ? ` · llega en ~${h.eta} min` : '';

  const top: string[] = [];
  if (hailC >= 2) top.push(`GRANIZO${mesh !== null && mesh >= 5 ? ` ≈${n1(mesh / 10)} CM` : ''}, PROB. ${CHANCE_TEXT[hailC].toUpperCase()}`);
  if (s.signals.includes('salto')) top.push('SALTO DE RAYOS');
  if (s.signals.includes('ot') || s.signals.includes('uv')) top.push('TOPE MUY FUERTE');
  const lines: string[] = [];
  if (top.length) lines.push(`Mayor peligro: ${top.join(' · ')}`);
  if (poh !== null)
    lines.push(`${bar(hailC)} Granizo: prob. ${Math.round(poh * 100)} %${mesh !== null && mesh >= 5 ? ` · hasta ≈${n1(mesh / 10)} cm` : ''} (radar, estimado)`);
  lines.push(
    `⚡ Rayos: ${n1(s.perMin)} por minuto${s.signals.includes('salto') ? ' · salto de rayos' : ''}${s.mega ? ` · ${s.mega.n} megarrayo${s.mega.n > 1 ? 's' : ''}` : ''}`,
  );
  if (dbz !== null) lines.push(`📡 Núcleo: ${Math.round(dbz)} dBZ${topKm !== null ? ` · tope ${n1(topKm)} km` : ''} (radar ${radars.join(', ')}, ${radarAt})`);
  const sat = [`tope ${Math.round(s.minC)} °C`];
  if (s.ot) sat.push('sobresale');
  if (s.uv) sat.push('U/V fría');
  if (s.cool && !s.cool.merged && s.cool.dC <= -5) sat.push(`se enfrió ${Math.round(-s.cool.dC)} °C en ${s.cool.minutes} min`);
  lines.push(`🛰️ Satélite: ${sat.join(' · ')}`);
  if (s.motion && s.motion.kmh >= 10) lines.push(`➡️ Va hacia el ${rumbo(s.motion.heading)} a ${s.motion.kmh} km/h${h.eta !== null ? ' (llegada estimada si sigue igual)' : ''}`);
  lines.push(`Datos observados (satélite GOES-19${radars.length ? ' y radar' : ''})${h.eta !== null ? '; la llegada es estimada' : ''}.`);
  return { title: `${strong ? '⛈️' : '🌩️'} ${what} ${where}${when}`, body: lines.join('\n'), tag: `tormenta-${s.id}`, url, important: strong };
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

const LEVEL_TXT: Record<string, string> = { amarillo: 'amarilla', naranja: 'naranja', rojo: 'roja' };

export function warningPayload(f: WarningFeature, update: boolean, url: string): PushPayload {
  const p = f.properties;
  const acp = p.kind === 'acp';
  const event = calm(p.event);
  const until = p.expires ? ` hasta las ${hora(Date.parse(p.expires))}` : '';
  const from = p.onset && Date.parse(p.onset) > Date.now() ? ` desde las ${hora(Date.parse(p.onset))}` : '';
  const title = acp
    ? `🚨 ${update ? 'Actualización: ' : ''}ACP: ${event} en tu zona`
    : `⚠️ ${update ? 'Actualización: ' : ''}Alerta ${LEVEL_TXT[p.level] ?? ''} por ${event.toLowerCase()}`.replace(/\s+/g, ' ');
  const desc = calm((p.description || p.headline || '').replace(/\s+/g, ' ').trim());
  const area = placeCase(p.areaName ?? '').replace(/[.\s]+$/, '');
  const when = `${from}${until}`.trim();
  const short = desc.length > 220 ? `${desc.slice(0, 217)}…` : desc;
  const body = [area && `${area}.`, when && `${when[0].toUpperCase()}${when.slice(1)}.`, short && `${short.replace(/[.\s]+$/, '')}.`, 'Fuente: SMN.'].filter(Boolean).join(' ');
  return { title, body, tag: `smn-${p.kind}-${p.event}`, url, important: acp || p.level === 'naranja' || p.level === 'rojo' };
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
  url: string;
}

/** Los avisos para una persona ahora; actualiza su memoria. */
export function check(mem: PushMemory, x: CheckInput): PushPayload[] {
  const out: PushPayload[] = [];
  // Olvidar lo vencido.
  for (const [k, until] of Object.entries(mem.caps)) if (until < x.now) delete mem.caps[k];
  for (const [k, v] of Object.entries(mem.storms)) if (x.now - v.t > 3 * 3600_000) delete mem.storms[k];

  // ---- SMN ----
  const here = warningsAtPoint(x.features, x.lon, x.lat).filter((f) => {
    const p = f.properties;
    if (p.kind === 'acp' ? !x.prefs.acp : !x.prefs.alertas) return false;
    // ACP: vigente ahora. Alertas: vigente o por empezar.
    return p.kind === 'acp' ? activeAt(f, x.now) : !p.expires || Date.parse(p.expires) > x.now;
  });
  const seen = new Set<string>();
  for (const f of here) {
    const p = f.properties;
    if (seen.has(p.capId) || mem.caps[p.capId]) continue;
    seen.add(p.capId);
    mem.caps[p.capId] = (p.expires ? Date.parse(p.expires) : x.now + 24 * 3600_000) + 3600_000;
    out.push(warningPayload(f, /update/i.test(p.msgType), x.url));
  }

  // ---- tormentas ----
  if (x.storms) {
    for (const h of stormsFor(x.storms, x.lon, x.lat, x.prefs.tormentas).slice(0, 2)) {
      const key = String(h.s.id);
      const prev = mem.storms[key];
      const ns = h.s.signals.length;
      const again = !prev || ns > prev.ns || (h.km < prev.km / 2 && x.now - prev.t > 20 * 60_000) || x.now - prev.t > STORM_REPEAT_MS;
      if (!again) continue;
      mem.storms[key] = { t: x.now, km: h.km, ns };
      out.push(stormPayload(h, x.url, coresIn(h, x.cores, x.now)));
    }
  }

  // ---- aviso rápido: radar + rayos, antes de que el satélite vea la nube fría ----
  // Una tormenta que recién nace todavía no tiene el tope frío que busca el satélite, pero el radar ya ve el núcleo
  // y el GLM ya ve los rayos. Criterio de Nubento: núcleo de ≥ 45 dBZ a ≤ 40 km de vos y rayos a ≤ 40 km en los
  // últimos 15 min. Sin rayos no hay aviso: un eco fuerte solo puede ser ruido (terreno, antenas).
  if (x.prefs.tormentas === 'todas' || x.prefs.tormentas === 'fuertes') {
    const quick = quickRadarStorm(x);
    if (quick) {
      const key = `r:${quick.c.radar}`;
      const prev = mem.storms[key];
      const sat = Object.keys(mem.storms).some((k) => !k.startsWith('r:') && x.now - (mem.storms[k]?.t ?? 0) < STORM_REPEAT_MS);
      const strongOk = x.prefs.tormentas === 'todas' || quick.dbz >= 55;
      if (strongOk && !sat && (!prev || x.now - prev.t > STORM_REPEAT_MS)) {
        mem.storms[key] = { t: x.now, km: quick.km, ns: 0 };
        out.push(quickPayload(quick, x.url));
      }
    }
  }

  // ---- rayos ----
  if (x.prefs.rayos && x.near?.complete) {
    const w = x.near.within;
    if (w && w.lastMin < 5 && !mem.rayo) {
      mem.rayo = { since: x.now };
      out.push({
        title: `⚡ Rayo a ${Math.round(x.near.nearest?.km ?? w.km)} km de vos`,
        body: `${w.n} rayo${w.n > 1 ? 's' : ''} a menos de ${SAFE_KM} km en la última media hora. Si estás afuera, buscá un lugar cerrado: un rayo puede caer hasta a ${SAFE_KM} km de la tormenta. Te avisamos cuando pasen ${SAFE_WAIT_MIN} min sin rayos cerca. Ubicación del satélite GOES-19, ±10 km.`,
        tag: 'rayos',
        url: x.url,
        important: true,
      });
    } else if (!w && mem.rayo) {
      mem.rayo = null;
      out.push({
        title: '✅ Pasaron 30 min sin rayos cerca',
        body: `No hubo rayos a menos de ${SAFE_KM} km de vos en la última media hora (satélite GOES-19). Igual mirá el cielo: si volvés a escuchar truenos, adentro de nuevo.`,
        tag: 'rayos',
        url: x.url,
      });
    }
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
