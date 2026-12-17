/**
 * Adaptador SMN Argentina: consulta los feeds RSS de alertas y ACP, descarga
 * cada CAP referenciado (con caché por URL: los nombres de archivo del SMN
 * llevan timestamp y no se reescriben) y mantiene un snapshot normalizado.
 */
import type { SourceStatus, WarningFeature, WarningKind } from '../../../shared/warnings.ts';
import { fixMislabeledUtc, isAcpLink, isCapLink, parseCap, parseFeedIndex, type ParsedCap } from './cap.ts';
import { zoneLabel, zonesFor } from '../../geo/zonas.ts';
import { capGroup, featureKey, groupsOf, Respaldo } from './respaldo.ts';

export { capGroup };

/** Completa nombre de zona y departamentos cubiertos (una vez por CAP: queda en caché). */
function addZones(cap: ParsedCap, kind: WarningKind): ParsedCap {
  // Los ACP se dibujan a mano y cruzan varios departamentos: muestreo más denso y umbral menor.
  const opts = kind === 'acp' ? { grid: 24, minShare: 0.05 } : { grid: 14, minShare: 0.12 };
  for (const f of cap.features) {
    const g = f.geometry;
    if (!g) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates as number[][][]] : (g.coordinates as number[][][][]);
    try {
      f.properties.zones = zonesFor(polys, opts);
    } catch {
      f.properties.zones = [];
    }
    if (f.properties.areaNameSource === 'ninguno' && f.properties.zones.length) {
      f.properties.areaName = zoneLabel(f.properties.zones);
      f.properties.areaNameSource = 'estimado';
    }
  }
  return cap;
}

export interface SmnFeedConfig {
  id: string;
  label: string;
  url: string;
  kind: WarningKind;
  /** Intervalo de sondeo en ms. Cloudflare del SMN cachea 60 s. */
  intervalMs: number;
}

export const SMN_FEEDS: SmnFeedConfig[] = [
  {
    id: 'smn-acp',
    label: 'SMN · Avisos a muy Corto Plazo',
    url: 'https://ssl.smn.gob.ar/feeds/CAP/avisocortoplazo/rss_acpCAP.xml',
    kind: 'acp',
    intervalMs: 60_000,
  },
  {
    id: 'smn-alertas',
    label: 'SMN · Alertas',
    url: 'https://ssl.smn.gob.ar/CAP/AR.php',
    kind: 'alerta',
    intervalMs: 180_000,
  },
];

const UA = 'Nubento/0.1 (visualizador de avisos; respeta cache-control)';
const CONCURRENCY = 6;
const TIMEOUT_MS = 20_000;

export type Fetcher = (url: string) => Promise<string>;

export const httpFetcher: Fetcher = async (url) => {
  const res = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'application/xml,text/xml,application/rss+xml;q=0.9,*/*;q=0.5' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  return res.text();
};

async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
}

/**
 * El mismo archivo CAP puede aparecer con otro servidor del SMN (el 17/12/2026 el índice pasó de ssl.smn.gob.ar a
 * www3.smn.gob.ar con las mismas rutas): la caché se indexa por ruta, no por dirección completa.
 */
const capKey = (link: string) => {
  try {
    return new URL(link).pathname;
  } catch {
    return link;
  }
};

/** Si el servidor del enlace no responde, el mismo archivo en ssl.smn.gob.ar (el servidor de siempre del SMN). */
export function sslFallback(link: string): string | null {
  try {
    const u = new URL(link);
    if (!/(^|\.)smn\.gob\.ar$/i.test(u.hostname) || u.hostname === 'ssl.smn.gob.ar') return null;
    u.hostname = 'ssl.smn.gob.ar';
    u.protocol = 'https:';
    return u.toString();
  } catch {
    return null;
  }
}

export class SmnFeed {
  readonly cfg: SmnFeedConfig;
  private capCache = new Map<string, ParsedCap>();
  private fetcher: Fetcher;
  features: WarningFeature[] = [];
  status: SourceStatus;

  /** Solo alertas: recuerda la última versión buena de cada grupo de archivos (ver respaldo.ts). */
  private respaldo: Respaldo | null;

  constructor(cfg: SmnFeedConfig, fetcher: Fetcher = httpFetcher, respaldo: Respaldo | null = null) {
    this.cfg = cfg;
    this.fetcher = fetcher;
    this.respaldo = respaldo;
    this.status = {
      id: cfg.id,
      label: cfg.label,
      url: cfg.url,
      ok: false,
      lastSuccess: null,
      lastAttempt: null,
      error: null,
      items: 0,
      note: null,
    };
  }

    /** Una pasada completa. Si falla, conserva el último snapshot bueno. */
  async refresh(): Promise<void> {
    this.status.lastAttempt = new Date().toISOString();
    try {
      const rss = parseFeedIndex(await this.fetcher(this.cfg.url));
      // El índice de alertas también incluye los ACP: esos los publica el feed de ACP, no se duplican.
      const capItems = rss.items.filter((it) => isCapLink(it.link) && !(this.cfg.kind === 'alerta' && isAcpLink(it.link)));
      const links = [...new Set(capItems.map((it) => it.link))];
      const filler = rss.items.find((it) => !isCapLink(it.link));
      // Referencia para detectar horas mal rotuladas: cuándo se armó el índice (o ahora, si no lo dice).
      const built = Date.parse(rss.pubDate ?? '');
      const ref = Number.isFinite(built) ? Math.min(built, Date.now()) : Date.now();

      const errors: string[] = [];
      const parsed = await mapLimit(links, CONCURRENCY, async (link) => {
        const hit = this.capCache.get(capKey(link));
        if (hit) return hit;
        try {
          const alt = sslFallback(link);
          const xml = await this.fetcher(link).catch((e) => (alt ? this.fetcher(alt) : Promise.reject(e)));
          const cap = addZones(fixMislabeledUtc(parseCap(xml, link, this.cfg.kind), ref), this.cfg.kind);
          this.capCache.set(capKey(link), cap);
          return cap;
        } catch (e) {
          errors.push(`${link}: ${(e as Error).message}`);
          return null;
        }
      });
      // Evitar crecimiento indefinido de la caché.
      const live = new Set(links.map(capKey));
      for (const k of this.capCache.keys()) if (!live.has(k)) this.capCache.delete(k);

      // Si no se pudo leer ninguno, es una falla de la fuente (no "no hay avisos"): se conserva lo último bueno.
      if (links.length && errors.length === links.length) throw new Error(`No se pudo leer ningún CAP (${errors.length}). Primero: ${errors[0]}`);
      const caps = parsed.filter((c): c is ParsedCap => !!c && c.status.toLowerCase() === 'actual');
      const porArchivo = links.map((link, i) => {
        const c = parsed[i];
        return { link, features: c && c.status.toLowerCase() === 'actual' ? c.features : [] };
      });
      let respaldo: WarningFeature[] = [];
      if (this.respaldo) {
        await this.respaldo.ready;
        const r = this.respaldo.apply(groupsOf(porArchivo));
        respaldo = r.extra;
        this.status.incompleto = r.nota;
      } else this.status.incompleto = duplicatedGroups(porArchivo);
      // Un mensaje que referencia a otro presente en el feed lo reemplaza.
      const superseded = new Set(caps.flatMap((c) => c.references));
      this.features = dedupeFeatures([
        ...caps.filter((c) => !superseded.has(c.identifier) && c.msgType.toLowerCase() !== 'cancel').flatMap((c) => c.features),
        ...respaldo,
      ]);

      this.status.ok = errors.length === 0 || caps.length > 0;
      this.status.error = errors.length ? `${errors.length} CAP con error. Primero: ${errors[0]}` : null;
      this.status.items = links.length;
      this.status.note = links.length === 0 && filler ? filler.description || filler.title : null;
      this.status.format = rss.format;
      this.status.lastSuccess = new Date().toISOString();
    } catch (e) {
      this.status.ok = false;
      this.status.error = (e as Error).message;
    }
  }
}

/**
 * El SMN a veces publica cada alerta dos veces, en grupos de archivos con distinto nombre e idéntico contenido
 * (17/12/2026 09:31: 102 "Tormenta_Llanura" y 102 "Tormenta_Patagonia", mismo polígono, horario y nivel). Se deja una.
 */
export function dedupeFeatures(features: WarningFeature[]): WarningFeature[] {
  const seen = new Set<string>();
  return features.filter((f) => {
    const k = featureKey(f);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Grupos que el SMN publicó con el contenido de otro grupo (todos sus avisos idénticos a los del otro). Es un error del
 * generador del SMN: las zonas de ese grupo no llegan a los datos abiertos. Devuelve el texto para avisar, o null.
 */
export function duplicatedGroups(caps: { link: string; features: WarningFeature[] }[]): string | null {
  const groups = new Map<string, Set<string>>();
  for (const c of caps) {
    const g = capGroup(c.link);
    if (!g) continue;
    const s = groups.get(g) ?? new Set<string>();
    for (const f of c.features) s.add(featureKey(f));
    groups.set(g, s);
  }
  const names = [...groups.keys()].sort();
  const dups: string[] = [];
  for (let i = 0; i < names.length; i++)
    for (let j = i + 1; j < names.length; j++) {
      const a = groups.get(names[i])!, b = groups.get(names[j])!;
      if (a.size && a.size === b.size && [...a].every((k) => b.has(k))) dups.push(`"${names[j]}" vino con los mismos ${a.size} avisos que "${names[i]}"`);
    }
  return dups.length ? `${dups.join('; ')}: las zonas propias de ese grupo no están en los datos abiertos (error del SMN).` : null;
}

/** Sondea todos los feeds con su propio intervalo y notifica cambios. */
export function startSmnPolling(onUpdate: () => void, fetcher?: Fetcher): SmnFeed[] {
  const feeds = SMN_FEEDS.map((c) => new SmnFeed(c, fetcher));
  for (const f of feeds) {
    const tick = async () => {
      await f.refresh();
      onUpdate();
      setTimeout(tick, f.cfg.intervalMs).unref();
    };
    void tick();
  }
  return feeds;
}
