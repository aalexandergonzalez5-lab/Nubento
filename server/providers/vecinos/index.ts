/**
 * Avisos oficiales de los países vecinos, en CAP 1.2. Las direcciones de los índices salen del registro oficial de
 * emisores de la OMM (Alert Hub, https://alert-hub-sources.s3.amazonaws.com/json), no están adivinadas.
 * Nubento no traduce ni cambia el texto: solo lo muestra con el nombre del organismo que lo emitió.
 */
import type { PaisVecino, SourceStatus, WarningFeature, WarningLevel, WarningProps } from '../../../shared/warnings.ts';
import { parseCap, parseRss, severityToLevel, type ParsedCap } from '../smn/cap.ts';
import { httpFetcher, type Fetcher } from '../smn/index.ts';

export interface VecinoConfig {
  id: string;
  pais: PaisVecino;
  nombre: string;
  provider: WarningProps['provider'];
  organismo: string;
  label: string;
  url: string;
  /** Únicos servidores de donde se baja un CAP: un índice adulterado no puede mandarnos a otro lado. */
  hosts: string[];
  web: string;
  /** Color del aviso. Sin esto, la correspondencia habitual con la severidad del CAP (ver severityToLevel). */
  nivel?: (p: WarningProps) => WarningLevel;
  /** Nombre del nivel en ese país, por severidad del CAP. */
  nombres?: Record<string, string>;
  /** Nombre legible de la zona. Sin esto, el del CAP. */
  zona?: (areaDesc: string) => { corta: string; larga: string };
}

const DEPTOS_UY = ['Artigas', 'Canelones', 'Cerro Largo', 'Colonia', 'Durazno', 'Flores', 'Florida', 'Lavalleja', 'Maldonado', 'Montevideo', 'Paysandú', 'Río Negro', 'Rivera', 'Rocha', 'Salto', 'San José', 'Soriano', 'Tacuarembó', 'Treinta y Tres'];

/** "A, B, C y 4 más". */
const resumir = (xs: string[], max = 3) => (xs.length > max + 1 ? `${xs.slice(0, max).join(', ')} y ${xs.length - max} más` : xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}` : (xs[0] ?? ''));

/**
 * INUMET escribe todo pegado: "Colonia(Todo el departamento), Durazno : Carlos Reyles, Durazno.Flores(Todo…), ".
 * Se separan los departamentos para el nombre corto y se ordena el texto largo.
 */
export function zonaUy(d: string): { corta: string; larga: string } {
  const re = new RegExp(`(?:^|[,.]\\s*)(${DEPTOS_UY.join('|')})\\s*(\\(Todo el departamento\\)|:)`, 'g');
  const hits = [...d.matchAll(re)];
  if (!hits.length) return { corta: resumir(d.split(/,\s*/).filter(Boolean)), larga: d };
  const partes = hits.map((m, i) => {
    const resto = d.slice(m.index! + m[0].length, hits[i + 1]?.index ?? d.length).replace(/^[\s.,]+|[\s.,]+$/g, '');
    return m[2] === ':' ? `${m[1]}: ${resto}` : `${m[1]} (todo el departamento)`;
  });
  return { corta: resumir(hits.map((m) => m[1]), 5), larga: partes.join('. ') };
}

export function zonaBr(d: string): { corta: string; larga: string } {
  const xs = d.replace(/^Aviso para as [áa]reas:\s*/i, '').split(/,\s*/).map((x) => x.trim()).filter(Boolean);
  return { corta: resumir(xs), larga: xs.join(', ') };
}

/** Color que escribe la DMH en el rótulo de cada zona: "Mapa 1 - Rojo". */
export function nivelPy(p: WarningProps): WarningLevel {
  const m = /-\s*(amarillo|naranja|rojo)\s*$/i.exec(p.areaDesc);
  return m ? (m[1].toLowerCase() as WarningLevel) : severityToLevel(p.severity);
}

/**
 * Chile no usa colores en el nombre: Aviso, Alerta y Alarma (en el CAP, Minor, Moderate y Severe o Extreme). Las
 * páginas de la DMC pintan el Aviso de amarillo y la Alerta de naranja (visto el 21/12/2026 en meteochile.xsl y en
 * los eventos AA…); la Alarma es el nivel siguiente.
 */
export function nivelCl(p: WarningProps): WarningLevel {
  const s = p.severity.toLowerCase();
  return s === 'minor' ? 'amarillo' : s === 'moderate' ? 'naranja' : s === 'severe' || s === 'extreme' ? 'rojo' : 'desconocido';
}

export const VECINOS: VecinoConfig[] = [
  {
    id: 'inumet-uy',
    pais: 'UY',
    nombre: 'Uruguay',
    provider: 'INUMET-UY',
    organismo: 'INUMET',
    label: 'Uruguay · Instituto Uruguayo de Meteorología (INUMET)',
    url: 'https://www.inumet.gub.uy/reportes/riesgo/rss.xml',
    hosts: ['www.inumet.gub.uy'],
    web: 'https://www.inumet.gub.uy/alerta',
    zona: zonaUy,
  },
  {
    id: 'dmh-py',
    pais: 'PY',
    nombre: 'Paraguay',
    provider: 'DMH-PY',
    organismo: 'DMH',
    label: 'Paraguay · Dirección de Meteorología e Hidrología (DMH)',
    url: 'https://cap-sources.s3.amazonaws.com/py-dmh-es/rss.xml',
    hosts: ['cap-sources.s3.amazonaws.com'],
    web: 'https://www.meteorologia.gov.py',
    nivel: nivelPy,
    // Los rótulos internos ("Mapa 1 - Rojo") no dicen nada de la zona.
    zona: (d) => (/^mapa\s*\d+/i.test(d) ? { corta: '', larga: '' } : { corta: d, larga: d }),
  },
  {
    id: 'inmet-br',
    pais: 'BR',
    nombre: 'Brasil',
    provider: 'INMET-BR',
    organismo: 'INMET',
    label: 'Brasil · Instituto Nacional de Meteorologia (INMET)',
    url: 'https://apiprevmet3.inmet.gov.br/avisos/rss',
    hosts: ['apiprevmet3.inmet.gov.br'],
    web: 'https://avisos.inmet.gov.br',
    nombres: { moderate: 'Perigo Potencial', severe: 'Perigo', extreme: 'Grande Perigo' },
    zona: zonaBr,
  },
  {
    id: 'dmc-cl',
    pais: 'CL',
    nombre: 'Chile',
    provider: 'DMC-CL',
    organismo: 'DMC',
    label: 'Chile · Dirección Meteorológica de Chile (DMC)',
    url: 'https://archivos.meteochile.gob.cl/portaldmc/rss/rss.php',
    hosts: ['archivos.meteochile.gob.cl'],
    web: 'https://www.meteochile.gob.cl',
    nivel: nivelCl,
    nombres: { minor: 'Aviso', moderate: 'Alerta', severe: 'Alarma', extreme: 'Alarma' },
  },
];

const INTERVAL_MS = 5 * 60_000;
const MAX_ITEMS = 120;
/** Un aviso sin fin informado se deja de mostrar a las 24 h de emitido (criterio de Nubento). */
const SIN_FIN_MS = 24 * 3600_000;
/** Los límites de Chile vienen con cientos de puntos por zona: se alisan ~200 m para que la web no pese de más. */
const ALISADO = 0.002;

/** Douglas-Peucker sobre un anillo cerrado (se parte en dos por el punto más lejano del primero). */
export function alisar(ring: number[][], tol = ALISADO): number[][] {
  if (ring.length < 12) return ring;
  const keep = new Uint8Array(ring.length);
  let far = 0, best = -1;
  for (let i = 1; i < ring.length - 1; i++) {
    const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]);
    if (d > best) [best, far] = [d, i];
  }
  keep[0] = keep[far] = keep[ring.length - 1] = 1;
  const stack = [[0, far], [far, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = ring[a], [bx, by] = ring[b];
    const len = Math.hypot(bx - ax, by - ay) || 1e-12;
    let m = -1, md = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - ring[i][1]) - (ax - ring[i][0]) * (by - ay)) / len;
      if (d > md) [md, m] = [d, i];
    }
    if (m > 0) {
      keep[m] = 1;
      stack.push([a, m], [m, b]);
    }
  }
  const out = ring.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : ring;
}

/** Pasa un CAP leído con el lector del SMN a los datos del organismo del país. */
export function adaptar(cap: ParsedCap, cfg: VecinoConfig): WarningFeature[] {
  const out: WarningFeature[] = [];
  for (const f of cap.features) {
    const p = f.properties;
    if (!f.geometry) continue; // sin polígono no se puede ubicar
    const z = cfg.zona?.(p.areaDesc) ?? { corta: p.areaDesc, larga: p.areaDesc };
    const g = f.geometry;
    out.push({
      ...f,
      geometry: {
        type: g.type,
        coordinates: g.type === 'Polygon' ? (g.coordinates as number[][][]).map((r) => alisar(r)) : (g.coordinates as number[][][][]).map((q) => q.map((r) => alisar(r))),
      },
      properties: {
        ...p,
        provider: cfg.provider,
        pais: cfg.pais,
        organismo: cfg.organismo,
        nivelOficial: cfg.nombres?.[p.severity.toLowerCase()],
        level: cfg.nivel?.(p) ?? severityToLevel(p.severity),
        areaDesc: z.larga,
        areaName: z.corta || cfg.nombre,
        areaNameSource: 'oficial',
        web: p.web && /^https?:\/\//i.test(p.web) ? p.web : cfg.web,
      },
    });
  }
  return out;
}

export function vigente(f: WarningFeature, now: number): boolean {
  const p = f.properties;
  const end = p.expires ? Date.parse(p.expires) : Date.parse(p.sent) + SIN_FIN_MS;
  return Number.isFinite(end) && end > now;
}

export class VecinoFeed {
  readonly cfg: VecinoConfig;
  readonly intervalMs = INTERVAL_MS;
  private fetcher: Fetcher;
  private cache = new Map<string, ParsedCap>();
  private all: WarningFeature[] = [];
  status: SourceStatus;

  constructor(cfg: VecinoConfig, fetcher: Fetcher = httpFetcher) {
    this.cfg = cfg;
    this.fetcher = fetcher;
    this.status = { id: cfg.id, label: cfg.label, url: cfg.url, ok: false, lastSuccess: null, lastAttempt: null, error: null, items: 0, note: null };
  }

  /** Los que siguen en pie ahora (estos índices conservan avisos vencidos de hace semanas). */
  features(now = Date.now()): WarningFeature[] {
    return this.all.filter((f) => vigente(f, now));
  }

  /** También los vencidos que el índice todavía conserva (para el historial). */
  todos = () => this.all;

  private esCap(link: string): boolean {
    try {
      const u = new URL(link);
      return u.protocol === 'https:' && this.cfg.hosts.includes(u.hostname);
    } catch {
      return false;
    }
  }

  async refresh(now = Date.now()): Promise<void> {
    this.status.lastAttempt = new Date(now).toISOString();
    try {
      const rss = parseRss(await this.fetcher(this.cfg.url));
      const links = [...new Set(rss.items.map((i) => i.link).filter((l) => this.esCap(l)))].slice(0, MAX_ITEMS);
      const errors: string[] = [];
      const caps: ParsedCap[] = [];
      for (let i = 0; i < links.length; i += 4)
        await Promise.all(
          links.slice(i, i + 4).map(async (link) => {
            try {
              const cap = this.cache.get(link) ?? parseCap(await this.fetcher(link), link, 'alerta');
              this.cache.set(link, cap);
              caps.push(cap);
            } catch (e) {
              errors.push(`${link}: ${(e as Error).message}`);
            }
          }),
        );
      for (const k of this.cache.keys()) if (!links.includes(k)) this.cache.delete(k);
      if (links.length && errors.length === links.length) throw new Error(`No se pudo leer ningún aviso. Primero: ${errors[0]}`);
      const reales = caps.filter((c) => c.status.toLowerCase() === 'actual');
      // Una actualización o cancelación reemplaza a los mensajes que nombra.
      const viejos = new Set(reales.flatMap((c) => c.references));
      this.all = reales.filter((c) => !viejos.has(c.identifier) && c.msgType.toLowerCase() !== 'cancel').flatMap((c) => adaptar(c, this.cfg));
      this.status.ok = true;
      this.status.error = errors.length ? `${errors.length} avisos no se pudieron leer. Primero: ${errors[0]}` : null;
      this.status.items = new Set(this.features(now).map((f) => f.properties.capId)).size;
      this.status.lastSuccess = new Date(now).toISOString();
    } catch (e) {
      this.status.ok = false;
      this.status.error = (e as Error).message;
    }
  }
}
