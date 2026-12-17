/**
 * Parser de RSS + CAP 1.2 del SMN. Funciones puras: entran strings XML,
 * salen objetos normalizados. Sin red, para poder testear con fixtures.
 */
import { XMLParser } from 'fast-xml-parser';
import type { WarningFeature, WarningKind, WarningLevel } from '../../../shared/warnings.ts';

const ARRAYS = new Set(['item', 'info', 'area', 'polygon', 'circle', 'parameter', 'geocode']);

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  parseTagValue: false, // todo como string: no queremos que "30" se vuelva número
  trimValues: true,
  processEntities: true,
  htmlEntities: true, // el SMN usa &#xE1; etc.
  isArray: (name) => ARRAYS.has(name),
});

export interface RssItem {
  title: string;
  link: string;
  description: string;
  guid: string;
  pubDate: string;
}

export interface RssFeed {
  items: RssItem[];
  pubDate: string | null;
}

const str = (v: unknown): string => (v == null ? '' : typeof v === 'object' ? '' : String(v).trim());

export function parseRss(xml: string): RssFeed {
  const doc = parser.parse(xml);
  const ch = doc?.rss?.channel;
  if (!ch) throw new Error('RSS inválido: falta rss/channel');
  const items: RssItem[] = (ch.item ?? []).map((it: any) => ({
    title: str(it.title),
    link: str(it.link),
    description: str(it.description),
    guid: str(typeof it.guid === 'object' ? it.guid['#text'] : it.guid),
    pubDate: str(it.pubDate),
  }));
  return { items, pubDate: str(ch.pubDate) || null };
}

/**
 * Un ítem apunta a un CAP si su link es un .xml de smn.gob.ar (o del host de fixtures de desarrollo).
 * Restringir el host evita que un índice adulterado haga que el servidor descargue de cualquier lado.
 * El feed ACP vacío trae un ítem de relleno que no es CAP.
 */
export function isCapLink(link: string): boolean {
  try {
    const u = new URL(link);
    const hostOk = /(^|\.)smn\.gob\.ar$/i.test(u.hostname) || u.hostname === 'fixture.nubento.local';
    return hostOk && (u.protocol === 'https:' || u.protocol === 'http:') && /\.xml$/i.test(u.pathname);
  } catch {
    return false;
  }
}

/**
 * ¿El enlace es un ACP? El índice de alertas (AR.php) también lista los ACP (visto el 16/12/2026);
 * como el feed de ACP ya los trae (y se consulta más seguido), el de alertas los ignora para no duplicarlos.
 */
export function isAcpLink(link: string): boolean {
  try {
    return new URL(link).pathname.includes('/avisocortoplazo/');
  } catch {
    return false;
  }
}

export interface FeedIndex extends RssFeed {
  /** 'rss' normal; 'html' cuando el SMN sirvió la página HTML del feed (visto el 16/12/2026). */
  format: 'rss' | 'html';
}

/**
 * Índice de avisos: RSS si se puede; si el SMN devuelve la versión HTML, se toman
 * los enlaces a CAP de la página (los datos reales están en cada CAP, no en el índice).
 */
export function parseFeedIndex(text: string): FeedIndex {
  const head = text.slice(0, 600).toLowerCase();
  if (!head.includes('<html') && !head.includes('<!doctype html')) return { ...parseRss(text), format: 'rss' };
  const links = [...text.matchAll(/href\s*=\s*"([^"]+)"/gi)].map((m) => m[1].replace(/&amp;/g, '&')).filter(isCapLink);
  if (!links.length && !/<h1[^>]*>[^<]*(RSS|CAP)/i.test(text)) throw new Error('Respuesta HTML sin avisos reconocibles (¿página de error?)');
  return {
    format: 'html',
    pubDate: null,
    items: [...new Set(links)].map((link) => ({ title: '', link, description: '', guid: link, pubDate: '' })),
  };
}

export function severityToLevel(sev: string): WarningLevel {
  switch (sev.toLowerCase()) {
    case 'extreme':
      return 'rojo';
    case 'severe':
      return 'naranja';
    case 'moderate':
    case 'minor':
      return 'amarillo';
    default:
      return 'desconocido';
  }
}

/** "lat,lon lat,lon ..." (CAP) → anillo GeoJSON [[lon,lat],...] cerrado. */
export function parseCapPolygon(text: string): number[][] | null {
  const ring: number[][] = [];
  for (const pair of text.trim().split(/\s+/)) {
    const [la, lo] = pair.split(',').map(Number);
    if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
    ring.push([round(lo), round(la)]);
  }
  if (ring.length < 3) return null;
  const [f, l] = [ring[0], ring[ring.length - 1]];
  if (f[0] !== l[0] || f[1] !== l[1]) ring.push([f[0], f[1]]);
  return ring.length >= 4 ? ring : null;
}

/** "lat,lon radioKm" (CAP) → polígono aproximado de 32 lados. */
export function parseCapCircle(text: string): number[][] | null {
  const m = text.trim().split(/\s+/);
  if (m.length !== 2) return null;
  const [la, lo] = m[0].split(',').map(Number);
  const r = Number(m[1]);
  if (![la, lo, r].every(Number.isFinite) || r <= 0) return null;
  const ring: number[][] = [];
  const dLat = r / 111.32;
  const dLon = r / (111.32 * Math.cos((la * Math.PI) / 180));
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * 2 * Math.PI;
    ring.push([round(lo + dLon * Math.cos(a)), round(la + dLat * Math.sin(a))]);
  }
  return ring;
}

const round = (n: number) => Math.round(n * 1e5) / 1e5;

export interface ParsedCap {
  identifier: string;
  /** Hora de emisión tal cual el CAP (ISO). */
  sent: string;
  references: string[];
  msgType: string;
  status: string;
  features: WarningFeature[];
}

/**
 * Parsea un mensaje CAP 1.2 completo. Puede traer varios <info> (idiomas)
 * y varias <area>; generamos un Feature por área del primer info en español
 * (o el primero disponible).
 */
export function parseCap(xml: string, sourceUrl: string, kind: WarningKind): ParsedCap {
  const doc = parser.parse(xml);
  const a = doc?.alert;
  if (!a) throw new Error('CAP inválido: falta <alert>');

  const identifier = str(a.identifier);
  const msgType = str(a.msgType);
  const status = str(a.status);
  // references: "sender,identifier,sent sender,identifier,sent ..."
  const references = str(a.references)
    .split(/\s+/)
    .map((r) => r.split(',')[1])
    .filter(Boolean);

  const infos: any[] = a.info ?? [];
  const info = infos.find((i) => str(i.language).toLowerCase().startsWith('es')) ?? infos[0];
  const features: WarningFeature[] = [];
  if (!info) return { identifier, sent: str(a.sent), references, msgType, status, features };

  const severity = str(info.severity);
  const base = {
    capId: identifier,
    provider: 'SMN-AR' as const,
    kind,
    event: str(info.event) || str(info.headline) || 'Aviso',
    headline: str(info.headline),
    description: str(info.description),
    instruction: str(info.instruction),
    severity,
    urgency: str(info.urgency),
    certainty: str(info.certainty),
    level: headlineLevel(str(info.headline)) ?? severityToLevel(severity),
    msgType,
    sent: str(a.sent),
    onset: str(info.onset) || str(info.effective) || null,
    expires: str(info.expires) || null,
    web: str(info.web) || null,
    sourceUrl,
  };

  const areas: any[] = info.area ?? [];
  areas.forEach((ar, idx) => {
    const rings: number[][][] = [];
    for (const p of ar.polygon ?? []) {
      const r = parseCapPolygon(str(p));
      if (r) rings.push(r);
    }
    for (const c of ar.circle ?? []) {
      const r = parseCapCircle(str(c));
      if (r) rings.push(r);
    }
    // En CAP, varios <polygon> en una misma área son zonas separadas (no huecos).
    const geometry =
      rings.length === 0
        ? null
        : rings.length === 1
          ? { type: 'Polygon' as const, coordinates: [rings[0]] }
          : { type: 'MultiPolygon' as const, coordinates: rings.map((r) => [r]) };
    features.push({
      type: 'Feature',
      geometry,
      properties: { ...base, id: `${identifier}#${idx}`, areaDesc: str(ar.areaDesc), areaName: str(ar.areaDesc), areaNameSource: str(ar.areaDesc) ? 'smn' : 'ninguno', zones: [] },
    });
  });

  return { identifier, sent: str(a.sent), references, msgType, status, features };
}

/** "AVISO NARANJA POR TORMENTAS FUERTES…" → naranja. El color escrito por el SMN gana sobre la inferencia por severity. */
export function headlineLevel(headline: string): WarningLevel | null {
  const m = /\b(?:AVISO|ALERTA)\s+(AMARILL[OA]|NARANJA|ROJ[OA])\b/i.exec(headline);
  if (!m) return null;
  const c = m[1].toLowerCase();
  return c.startsWith('amarill') ? 'amarillo' : c === 'naranja' ? 'naranja' : 'rojo';
}

const MARGIN_MS = 20 * 60_000;
const ART_MS = 3 * 3600_000;

/**
 * Los CAP de ACP del SMN traen la hora en UTC rotulada como "-03:00" (verificado el 16/12/2026: el archivo
 * 2026_12_16_2341 dice sent 23:41-03:00, pero el servidor lo modificó a las 23:42 UTC y el índice que lo listaba
 * se armó a las 00:00 UTC). Si la emisión queda más de 20 min después de `refMs` (cuándo se armó el índice o
 * cuándo se consultó) y restando 3 h cierra, se toman las horas como UTC y se marca `timeFixed`.
 * Si algún día el SMN lo corrige, la emisión ya no queda "en el futuro" y no se toca nada.
 */
export function fixMislabeledUtc(cap: ParsedCap, refMs: number): ParsedCap {
  const sent = Date.parse(cap.sent);
  if (!Number.isFinite(sent) || sent - refMs <= MARGIN_MS || sent - ART_MS - refMs > MARGIN_MS) return cap;
  const asUtc = (iso: string | null) => {
    if (!iso) return iso;
    const t = Date.parse(iso.replace(/(Z|[+-]\d\d:?\d\d)$/, 'Z'));
    return Number.isFinite(t) ? new Date(t).toISOString() : iso;
  };
  for (const f of cap.features) {
    const p = f.properties;
    p.sent = asUtc(p.sent)!;
    p.onset = asUtc(p.onset);
    p.expires = asUtc(p.expires);
    p.timeFixed = true;
  }
  return { ...cap, sent: asUtc(cap.sent)! };
}
