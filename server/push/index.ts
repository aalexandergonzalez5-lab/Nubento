/**
 * Notificaciones al celu (Web Push, estándar de los navegadores): cada persona que las prende deja su suscripción y
 * su punto (redondeado a ~1 km). Cada 2 minutos se miran los avisos del SMN, las tormentas del satélite y los rayos,
 * y se manda lo nuevo (reglas.ts).
 *
 * Claves y guardado:
 * - Las claves VAPID (las que prueban que los avisos vienen de Nubento) salen de un secreto del servidor
 *   (NUBENTO_PUSH_SECRETO; si no está, se derivan del token de GitHub o de la clave del editor, con otro uso).
 *   Sin ningún secreto se inventan al arrancar (sirve para probar; al reiniciar hay que volver a suscribirse).
 * - Las suscripciones se guardan CIFRADAS (AES-256-GCM) en el mismo lugar que el editor (server/github-file.ts):
 *   el repositorio es público, así que sin el secreto no se puede leer quién está suscripto ni dónde.
 */
import { createCipheriv, createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import * as webpush from 'web-push';
import { motivo, traerViejo, type TextFile } from '../github-file.ts';
import type { WarningFeature } from '../../shared/warnings.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import type { NearLightning } from '../../shared/rayos.ts';
import { DEFAULT_PUSH_PREFS, type PushPayload, type PushPrefs, type PushStatus } from '../../shared/avisos-push.ts';
import type { Vivo } from '../../shared/inicio.ts';
import { check, emptyMemory, hayRioCerca, wantsSummary, type LluviaFuerte, type PushMemory } from './reglas.ts';
import type { EstacionMeteo } from '../../shared/estaciones.ts';
import type { EstacionRio } from '../../shared/rios.ts';
import type { ModelsPointResponse } from '../../shared/modelos.ts';

const CHECK_MS = 2 * 60_000;
const SAVE_DELAY_MS = 5_000;
const SILENCIO_MS = 6 * 3600_000;
const MAX_SUBS = 5000;
/** Si te movés menos que esto, es la misma tormenta: no se empieza de cero (repetiría todo a quien anda en la ruta). */
const MISMA_ZONA_KM = 50;
const REINTENTO_MS = 1500;
/** Servicios de notificaciones de los navegadores: solo a esos se les manda (nunca a una dirección cualquiera). */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /\.notify\.windows\.com$/];

interface Sub {
  sub: { endpoint: string; keys: { p256dh: string; auth: string } };
  lon: number;
  lat: number;
  prefs: PushPrefs;
  mem: PushMemory;
  created: number;
}

export interface PushDeps {
  file: TextFile;
  secret?: string;
  /** Fuentes (las mismas que usa la web). */
  features(): WarningFeature[];
  storms(): Promise<SatStorm[] | null>;
  near(lon: number, lat: number): Promise<NearLightning | null>;
  /** Lluvia estimada más fuerte cerca del punto, y adentro de una tormenta (mm/h). */
  lluvia?(lon: number, lat: number): LluviaFuerte | null;
  lluviaEn?(s: SatStorm): number | null;
  /** De un sistema enorme, lo que llega a ese lugar. */
  vivo?(s: SatStorm, lon: number, lat: number): Vivo | null | undefined;
  /** Altura de los ríos (todas las estaciones). */
  rios?(): EstacionRio[];
  /** Estaciones meteorológicas oficiales con dato vigente. */
  estaciones?(): EstacionMeteo[];
  /** Km del punto a la orilla más cercana. */
  orilla?(lon: number, lat: number): Promise<number>;
  /** Pronóstico de los modelos en el punto (para el resumen de la mañana). */
  modelos?(lon: number, lat: number): ModelsPointResponse | null;
  url: string;
  /** Dirección de la foto del satélite para ese punto (y la tormenta que se le sigue). null: no hay imagen. */
  foto?(lon: number, lat: number, tormenta: number | null): string | null;
  /** Hora de la última imagen del satélite (ms). */
  satHora?(): number | null;
  send?: (sub: Sub['sub'], body: string) => Promise<{ statusCode: number }>;
  log?: (m: string) => void;
}

const round = (x: number) => Math.round(x * 100) / 100;

export function validEndpoint(u: unknown): u is string {
  if (typeof u !== 'string' || u.length > 1000) return false;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && PUSH_HOSTS.some((r) => r.test(url.hostname));
  } catch {
    return false;
  }
}

function parsePrefs(p: unknown): PushPrefs {
  const o = (p ?? {}) as Partial<PushPrefs>;
  return {
    acp: o.acp !== false,
    alertas: o.alertas !== false,
    tormentas: o.tormentas === 'fuertes' || o.tormentas === 'no' ? o.tormentas : DEFAULT_PUSH_PREFS.tormentas,
    rayos: o.rayos !== false,
    resumen: o.resumen !== false,
    rios: o.rios !== false,
    medido: o.medido !== false,
  };
}

/** Llevan foto los avisos de tormentas (también los oficiales); no los finales, ni calor, viento o ríos. */
export const llevaFoto = (p: PushPayload) => (p.tag === 'tormenta' && !p.silent) || (/-(acp|alerta)/.test(p.tag) && /torment|rayo|tempestade/i.test(`${p.title} ${p.body}`));

export class PushService {
  private subs = new Map<string, Sub>();
  /** Bajas desde que arrancó: lo viejo que se trae después no las revive. */
  private bajas = new Set<string>();
  private key: Buffer;
  readonly publicKey: string;
  readonly persistente: boolean;
  private saveTimer: NodeJS.Timeout | null = null;
  private running = false;
  private lastTest = new Map<string, number>();
  readonly ready: Promise<void>;
  private deps: PushDeps;

  constructor(deps: PushDeps) {
    this.deps = deps;
    const secret = deps.secret?.trim();
    const seed = secret ? Buffer.from(secret) : randomBytes(32);
    const derive = (info: string) => Buffer.from(hkdfSync('sha256', seed, 'nubento-push', info, 32));
    this.key = derive('guardado');
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(derive('vapid'));
    this.publicKey = ecdh.getPublicKey().toString('base64url');
    webpush.setVapidDetails(deps.url, this.publicKey, ecdh.getPrivateKey().toString('base64url'));
    this.persistente = Boolean(secret) && deps.file.persistente;
    this.ready = this.load();
    void this.ready.then(() => traerViejo(deps.file, async (t) => {
      const n = this.sumar(t);
      deps.log?.(`avisos: ${n} suscripciones recuperadas de lo guardado antes`);
      await deps.file.write(this.contenido(), `avisos: ${this.subs.size} suscripciones`);
    }, deps.log ?? (() => {}), 'avisos'));
  }

  status(): PushStatus {
    return { clave: this.publicKey, persistente: this.persistente };
  }

  get count() {
    return this.subs.size;
  }

  // ---------- guardado cifrado ----------
  private seal(text: string) {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    const ct = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
  }

  private open(b64: string): string {
    const b = Buffer.from(b64.trim(), 'base64');
    const d = createDecipheriv('aes-256-gcm', this.key, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  }

  /** Agrega las que no estén ya (las de ahora ganan) ni se hayan dado de baja recién. */
  private sumar(t: string): number {
    let n = 0;
    for (const s of JSON.parse(this.open(t)) as Sub[])
      if (validEndpoint(s.sub?.endpoint) && !this.subs.has(s.sub.endpoint) && !this.bajas.has(s.sub.endpoint)) {
        this.subs.set(s.sub.endpoint, { ...s, prefs: parsePrefs(s.prefs), mem: s.mem ?? emptyMemory() });
        n++;
      }
    return n;
  }

  private contenido() {
    return this.seal(JSON.stringify([...this.subs.values()]));
  }

  private async load() {
    try {
      const t = await this.deps.file.read();
      if (!t) return;
      this.sumar(t);
      this.deps.log?.(`avisos: ${this.subs.size} suscripciones leídas`);
    } catch (e) {
      // Otro secreto (o archivo roto): se empieza de cero; la web vuelve a suscribir a cada uno al abrirla.
      this.deps.log?.(`avisos: no se pudieron leer las suscripciones (${motivo(e)})`);
    }
  }

  private scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.saveNow();
    }, SAVE_DELAY_MS);
    this.saveTimer.unref?.();
  }

  async saveNow() {
    try {
      await this.deps.file.write(this.contenido(), `avisos: ${this.subs.size} suscripciones`);
    } catch (e) {
      this.deps.log?.(`avisos: no se pudo guardar (${motivo(e)})`);
    }
  }

  // ---------- altas y bajas ----------
  async subscribe(body: unknown): Promise<{ ok: true; nuevo: boolean } | { error: string }> {
    await this.ready;
    const b = (body ?? {}) as { sub?: Sub['sub']; lon?: number; lat?: number; prefs?: unknown };
    const s = b.sub;
    if (!s || !validEndpoint(s.endpoint) || typeof s.keys?.p256dh !== 'string' || typeof s.keys?.auth !== 'string' || s.keys.p256dh.length > 200 || s.keys.auth.length > 100)
      return { error: 'Suscripción inválida' };
    const lon = Number(b.lon), lat = Number(b.lat);
    // De Ecuador a Tierra del Fuego, de Chile a Brasil: la zona que cubren los datos.
    if (!(lon >= -82 && lon <= -40 && lat >= -60 && lat <= -10)) return { error: 'Ese lugar está fuera de la zona que cubre Nubento' };
    const prev = this.subs.get(s.endpoint);
    if (!prev && this.subs.size >= MAX_SUBS) return { error: 'Hay demasiadas suscripciones: probá más tarde' };
    const lejos = prev && Math.hypot((prev.lon - lon) * Math.cos((lat * Math.PI) / 180), prev.lat - lat) * 111.2 > MISMA_ZONA_KM;
    this.bajas.delete(s.endpoint);
    this.subs.set(s.endpoint, {
      sub: { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } },
      lon: round(lon),
      lat: round(lat),
      prefs: parsePrefs(b.prefs),
      mem: prev && !lejos ? prev.mem : emptyMemory(),
      created: prev?.created ?? Date.now(),
    });
    this.scheduleSave();
    return { ok: true, nuevo: !prev };
  }

  async unsubscribe(endpoint: unknown) {
    await this.ready;
    if (typeof endpoint === 'string') {
      if (this.bajas.size < MAX_SUBS) this.bajas.add(endpoint);
      if (this.subs.delete(endpoint)) this.scheduleSave();
    }
    return { ok: true };
  }

  /** El botón «Silenciar 6 h» de la notificación. */
  async silence(endpoint: unknown, now = Date.now()) {
    await this.ready;
    const s = typeof endpoint === 'string' ? this.subs.get(endpoint) : undefined;
    if (!s) return { ok: false };
    s.mem.silencio = now + SILENCIO_MS;
    this.scheduleSave();
    return { ok: true, hasta: s.mem.silencio };
  }

  async test(endpoint: unknown): Promise<{ ok: boolean; error?: string }> {
    await this.ready;
    const s = typeof endpoint === 'string' ? this.subs.get(endpoint) : undefined;
    if (!s) return { ok: false, error: 'No estás suscripto' };
    const last = this.lastTest.get(s.sub.endpoint) ?? 0;
    if (Date.now() - last < 30_000) return { ok: false, error: 'Esperá unos segundos' };
    this.lastTest.set(s.sub.endpoint, Date.now());
    const ok = await this.push(s, {
      title: '✅ Avisos de Nubento prendidos',
      body: 'Te avisamos poco y solo lo de tu zona: si el satélite ve que viene una tormenta, cuando está por llegar y cuando pasó. La foto es tu zona ahora.',
      tag: 'prueba',
      foto: this.deps.foto?.(s.lon, s.lat, null) ?? undefined,
      url: this.deps.url,
    });
    return ok ? { ok: true } : { ok: false, error: 'El servicio de notificaciones del navegador no la aceptó' };
  }

  // ---------- envío ----------
  private async push(s: Sub, p: PushPayload, reintento = true): Promise<boolean> {
    try {
      const body = JSON.stringify(p);
      const r = this.deps.send
        ? await this.deps.send(s.sub, body)
        : await webpush.sendNotification(s.sub, body, {
            // «high»: con el celu quieto y la pantalla apagada, Android guarda lo «normal» para después, y a la media hora ya venció.
            TTL: p.tag === 'tormenta' ? 1800 : 2 * 3600, urgency: p.silent ? 'normal' : 'high', timeout: 10_000, topic: p.tag.replace(/[^\w-]/g, '').slice(0, 32),
          });
      return r.statusCode < 300;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      // 404/410: la suscripción ya no existe (desinstaló, borró datos o apagó los avisos).
      if (code === 404 || code === 410) {
        this.subs.delete(s.sub.endpoint);
        this.scheduleSave();
      } else {
        // Corte de red o servicio ocupado: una vez más. Si no, ese aviso se pierde (ya quedó anotado como mandado).
        if (reintento && (!code || code === 429 || code >= 500)) {
          await new Promise((r) => setTimeout(r, REINTENTO_MS));
          return this.push(s, p, false);
        }
        this.deps.log?.(`avisos: envío falló (${code ?? motivo(e)})`);
      }
      return false;
    }
  }

  /** Una vuelta: mira las fuentes y manda lo nuevo a cada uno. */
  async tick(now = Date.now()) {
    if (this.running) return;
    this.running = true;
    try {
      await this.ready;
      if (!this.subs.size) return;
      const features = this.deps.features();
      const rios = this.deps.rios?.() ?? [];
      const estaciones = this.deps.estaciones?.() ?? [];
      const needStorms = [...this.subs.values()].some((s) => s.prefs.tormentas !== 'no' || s.prefs.medido);
      const storms = needStorms ? await this.deps.storms().catch(() => null) : null;
      let changed = false, mandados = 0, fallados = 0;
      for (const s of [...this.subs.values()]) {
        const near = s.prefs.rayos || s.prefs.tormentas !== 'no' ? await this.deps.near(s.lon, s.lat).catch(() => null) : null;
        const before = JSON.stringify(s.mem);
        const modelos = s.prefs.resumen && wantsSummary(s.mem, now) ? (this.deps.modelos?.(s.lon, s.lat) ?? null) : null;
        const naciente = near?.nearest && near.nearest.km <= 40 && near.nearest.minAgo <= 15;
        const lluvia = naciente ? (this.deps.lluvia?.(s.lon, s.lat) ?? null) : null;
        const orillaKm = s.prefs.rios && this.deps.orilla && hayRioCerca({ now, lon: s.lon, lat: s.lat, rios }) ? await this.deps.orilla(s.lon, s.lat).catch(() => null) : null;
        const out = check(s.mem, { now, lon: s.lon, lat: s.lat, prefs: s.prefs, features, storms, near, lluvia, lluviaEn: this.deps.lluviaEn, vivo: this.deps.vivo, modelos, rios, orillaKm, estaciones, url: this.deps.url, sat: this.deps.satHora?.() ?? null });
        if (JSON.stringify(s.mem) !== before) changed = true;
        // Silenciado: se sigue la tormenta igual, pero no se manda nada.
        if ((s.mem.silencio ?? 0) > now) continue;
        for (const p of out.slice(0, 3)) {
          if (llevaFoto(p)) p.foto = this.deps.foto?.(s.lon, s.lat, s.mem.tormenta?.hilo?.id ?? null) ?? undefined;
          if (await this.push(s, p)) mandados++;
          else fallados++;
        }
      }
      if (mandados || fallados) this.deps.log?.(`avisos: ${mandados} mandados, ${fallados} no salieron (${this.subs.size} suscripciones)`);
      if (changed) this.scheduleSave();
    } finally {
      this.running = false;
    }
  }

  /** Arranca la vuelta cada 2 min. Con suscriptores, también se visita a sí mismo para que Render no lo duerma. */
  start(selfUrl?: string) {
    const t = setInterval(() => void this.tick(), CHECK_MS);
    t.unref?.();
    if (selfUrl) {
      const k = setInterval(() => {
        if (this.subs.size) void fetch(`${selfUrl}/api/health`, { signal: AbortSignal.timeout(10_000) }).catch(() => {});
      }, 10 * 60_000);
      k.unref?.();
    }
  }
}
