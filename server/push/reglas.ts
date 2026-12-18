/**
 * Cuándo y qué avisar a cada persona (sin red ni estado global: se prueba solo).
 *
 * - ACP y alertas del SMN que tocan su punto: una vez por mensaje CAP (una actualización es un mensaje nuevo).
 * - Tormentas del satélite (nube fría con rayos, server/providers/goes/tormentas.ts): si la nube está a 40 km o menos,
 *   o si se mueve hacia el punto y llegaría en 90 min o menos siguiendo igual. Se vuelve a avisar si suma señales de
 *   tormenta severa o se acerca a la mitad de la distancia; si no, como mucho una vez por hora por tormenta.
 * - Rayos a 16 km o menos (alcance del rayo según el Servicio Meteorológico de EE.UU.) y, cuando pasan 30 min sin
 *   rayos a esa distancia, el aviso de que ya pasó (la regla de los 30 min del mismo servicio).
 * - Resumen de la mañana (de 8 a 12, hora argentina, una vez por día) del potencial de tormentas de hoy según ECMWF,
 *   GFS e ICON: solo si algún modelo da SHIP mayor a 1 o cortante de supercelda con inestabilidad (umbrales del SPC),
 *   o si al menos 2 modelos dan lluvia con inestabilidad (criterio propio, shared/modelos.ts).
 * Las distancias de 40 km y 90 min, y el «2 modelos», son elecciones de Nubento, no umbrales científicos.
 */
import type { WarningFeature } from '../../shared/warnings.ts';
import type { SatSignal, SatStorm } from '../../shared/tormentas-sat.ts';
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

const SIG_TEXT: Record<SatSignal, string> = { ot: 'tope que sobresale', uv: 'U/V fría', salto: 'salto de rayos' };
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

export function stormPayload(h: StormHit, url: string): PushPayload {
  const { s } = h;
  const ns = s.signals.length;
  const what = s.big ? 'Sistema de tormentas' : ns ? 'Tormenta fuerte' : 'Tormenta';
  const where = h.km === 0 ? 'encima tuyo' : `a ${Math.round(h.km)} km al ${rumbo(h.from)}`;
  const lines = [
    h.eta !== null ? `Viene hacia vos a ${s.motion!.kmh} km/h: llegaría en ~${h.eta} min si sigue igual (estimado).` : s.motion && s.motion.kmh >= 10 ? `Se mueve hacia el ${rumbo(s.motion.heading)} a ${s.motion.kmh} km/h.` : '',
    ns ? `Señales de tormenta severa: ${s.signals.map((x) => SIG_TEXT[x]).join(', ')}.` : '',
    `${n1(s.perMin)} rayos por minuto${s.mega ? ` · ${s.mega.n} megarrayo${s.mega.n > 1 ? 's' : ''}` : ''} · tope ${Math.round(s.minC)} °C.`,
  ].filter(Boolean);
  return { title: `${ns >= 2 ? '⛈️' : '🌩️'} ${what} ${where}`, body: lines.join(' '), tag: `tormenta-${s.id}`, url, important: ns >= 2 };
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
      out.push(stormPayload(h, x.url));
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
