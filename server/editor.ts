/**
 * PRIV (acceso privado de Nubento) → alertas a mano: el administrador entra con la clave de PRIV y carga a mano zonas de alerta que el mapa oficial del SMN
 * (smn.gob.ar/alertas) muestra pero que no están en sus datos abiertos (CAP). Ejemplo: Cuyo, 16 y 17/12/2026.
 *
 *   GET  /api/priv/estado   → { habilitado, persistente }            (sin clave)
 *   POST /api/priv/entrar   { clave } → { token, vence }               (con freno a los intentos fallidos)
 *   GET  /api/priv/alertas  → { alertas, persistente, guardado }       (con token)
 *   PUT  /api/priv/alertas  { alertas } → igual                        (con token; reemplaza la lista entera)
 *   GET  /api/priv/deptos   → GeoJSON de departamentos para elegir     (con token)
 *
 * Configuración (variables de entorno, nunca en el repositorio):
 *   NUBENTO_PRIV_CLAVE  la clave (mínimo 8 caracteres). Sin ella PRIV queda apagado.
 *   NUBENTO_GH_TOKEN    token de GitHub con permiso de escritura en "Contents" de este repositorio. Con él, las
 *                       alertas se guardan en la rama NUBENTO_GH_RAMA (por defecto "datos-priv"), que Render no
 *                       publica (no gasta minutos de build). Sin él se guardan en un archivo temporal que se pierde
 *                       cuando Render reinicia o duerme el servicio.
 *   NUBENTO_GH_REPO     dueño/repositorio (por defecto aalexandergonzalez5-lab/Nubento).
 *
 * Lo cargado se publica marcado como manual (provider "Nubento", manual: true) y la interfaz lo aclara siempre.
 */
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WarningFeature, WarningLevel, ZoneRef } from '../shared/warnings.ts';
import { deptoPorId, listaDeptos, type Depto } from './geo/zonas.ts';

export type NivelManual = Exclude<WarningLevel, 'desconocido'>;

export interface AlertaManual {
  id: string;
  nivel: NivelManual;
  /** Como lo escribe el SMN ("Tormentas", "Lluvias"…): así se agrupa con la alerta oficial del mismo fenómeno. */
  fenomeno: string;
  /** ISO 8601 */
  desde: string;
  hasta: string;
  /** Ids de departamento del IGN (los de server/data/departamentos.json). */
  deptos: string[];
  nota: string;
  editada: string;
}

export interface EditorStore {
  readonly persistente: boolean;
  readonly donde: string;
  load(): Promise<AlertaManual[]>;
  save(list: AlertaManual[], mensaje: string): Promise<void>;
}

const MAX_ALERTAS = 200;
const MAX_DEPTOS = 600;
const MAX_DIAS = 10;
const NIVELES: NivelManual[] = ['amarillo', 'naranja', 'rojo'];
const SEVERITY: Record<NivelManual, string> = { amarillo: 'Moderate', naranja: 'Severe', rojo: 'Extreme' };
const CABA = 'Ciudad Autónoma de Buenos Aires';

// ---------- validación ----------

/** Valida y normaliza lo que manda el navegador. Devuelve el error en castellano si algo no cierra. */
export function validar(input: unknown): { ok: true; alertas: AlertaManual[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: 'Se esperaba una lista de alertas.' };
  if (input.length > MAX_ALERTAS) return { ok: false, error: `Máximo ${MAX_ALERTAS} alertas.` };
  const out: AlertaManual[] = [];
  const ids = new Set<string>();
  for (const [i, raw] of input.entries()) {
    const n = `Alerta ${i + 1}`;
    if (!raw || typeof raw !== 'object') return { ok: false, error: `${n}: formato inválido.` };
    const a = raw as Record<string, unknown>;
    const nivel = a.nivel as NivelManual;
    if (!NIVELES.includes(nivel)) return { ok: false, error: `${n}: nivel inválido.` };
    const fenomeno = typeof a.fenomeno === 'string' ? a.fenomeno.trim().replace(/\s+/g, ' ') : '';
    if (!fenomeno || fenomeno.length > 40) return { ok: false, error: `${n}: falta el fenómeno (hasta 40 letras).` };
    const desde = Date.parse(String(a.desde));
    const hasta = Date.parse(String(a.hasta));
    if (!Number.isFinite(desde) || !Number.isFinite(hasta)) return { ok: false, error: `${n}: fechas inválidas.` };
    if (hasta <= desde) return { ok: false, error: `${n}: "hasta" tiene que ser después de "desde".` };
    if (hasta - desde > MAX_DIAS * 86_400_000) return { ok: false, error: `${n}: dura más de ${MAX_DIAS} días.` };
    const deptos = Array.isArray(a.deptos) ? [...new Set(a.deptos.filter((d): d is string => typeof d === 'string'))] : [];
    if (!deptos.length) return { ok: false, error: `${n}: no tiene departamentos.` };
    if (deptos.length > MAX_DEPTOS) return { ok: false, error: `${n}: demasiados departamentos.` };
    const malo = deptos.find((d) => !deptoPorId(d));
    if (malo) return { ok: false, error: `${n}: departamento desconocido (${malo.slice(0, 20)}).` };
    const nota = typeof a.nota === 'string' ? a.nota.trim().slice(0, 300) : '';
    let id = typeof a.id === 'string' && /^[a-z0-9-]{6,40}$/.test(a.id) ? a.id : randomUUID();
    if (ids.has(id)) id = randomUUID();
    ids.add(id);
    const editada = typeof a.editada === 'string' && Number.isFinite(Date.parse(a.editada)) ? a.editada : new Date().toISOString();
    out.push({ id, nivel, fenomeno, desde: new Date(desde).toISOString(), hasta: new Date(hasta).toISOString(), deptos, nota, editada });
  }
  return { ok: true, alertas: out };
}

/** Lo cargado a mano, como avisos normales (marcados como manuales). No incluye los vencidos. */
export function aFeatures(alertas: AlertaManual[], now = Date.now()): WarningFeature[] {
  return alertas
    .filter((a) => Date.parse(a.hasta) > now)
    .map((a) => {
      const ds = a.deptos.map(deptoPorId).filter((d): d is Depto => !!d);
      const zones: ZoneRef[] = [];
      let caba = false;
      for (const d of ds) {
        if (d.c === 'Comuna') {
          if (caba) continue;
          caba = true;
          zones.push({ id: 'caba', nombre: 'Ciudad de Buenos Aires', provincia: CABA, share: 0, cover: 1 });
        } else zones.push({ id: d.id, nombre: d.n, provincia: d.p, share: 0, cover: 1 });
      }
      for (const z of zones) z.share = Math.round((1 / zones.length) * 100) / 100;
      const provs = [...new Set(zones.map((z) => (z.provincia === CABA ? 'CABA' : z.provincia)))];
      return {
        type: 'Feature' as const,
        geometry: { type: 'MultiPolygon' as const, coordinates: ds.flatMap((d) => d.g) },
        properties: {
          id: `manual:${a.id}`,
          capId: `manual:${a.id}`,
          provider: 'Nubento' as const,
          kind: 'alerta' as const,
          event: a.fenomeno,
          headline: `Alerta ${a.nivel} por ${a.fenomeno.toLowerCase()}`,
          description: a.nota,
          instruction: '',
          areaDesc: '',
          areaName: provs.join(', '),
          areaNameSource: 'manual' as const,
          manual: true,
          zones,
          severity: SEVERITY[a.nivel],
          urgency: '',
          certainty: '',
          level: a.nivel,
          msgType: 'Alert',
          sent: a.editada,
          onset: a.desde,
          expires: a.hasta,
          web: 'https://www.smn.gob.ar/alertas',
          sourceUrl: 'https://www.smn.gob.ar/alertas',
        },
      };
    });
}

/** Departamentos para el selector del editor de alertas (GeoJSON liviano: id, nombre y provincia). */
export function deptosGeoJson(): string {
  return JSON.stringify({
    type: 'FeatureCollection',
    features: listaDeptos().map((d) => ({
      type: 'Feature',
      properties: { id: d.id, n: d.c === 'Comuna' ? `${d.n} (CABA)` : d.n, p: d.p },
      geometry: { type: 'MultiPolygon', coordinates: d.g },
    })),
  });
}

// ---------- dónde se guarda ----------

/** Archivo temporal: sirve para probar; en Render se pierde cuando el servicio se reinicia o se duerme. */
export function fileStore(path = join(tmpdir(), 'nubento-editor-alertas.json')): EditorStore {
  return {
    persistente: false,
    donde: 'archivo temporal del servidor (se pierde si Render se reinicia o se duerme)',
    async load() {
      try {
        const v = validar(JSON.parse(await readFile(path, 'utf8')));
        return v.ok ? v.alertas : [];
      } catch {
        return [];
      }
    },
    async save(list) {
      await writeFile(path, JSON.stringify(list, null, 1));
    },
  };
}

/** Un archivo JSON en una rama aparte del repositorio de GitHub (API de contenidos). */
export function githubStore(opts: { token: string; repo: string; branch: string; path?: string; fetchImpl?: typeof fetch }): EditorStore {
  const f = opts.fetchImpl ?? fetch;
  const path = opts.path ?? 'editor/alertas-manuales.json';
  const api = `https://api.github.com/repos/${opts.repo}`;
  const headers = {
    authorization: `Bearer ${opts.token}`,
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    'user-agent': 'Nubento',
  };
  let sha: string | undefined;
  const call = (url: string, init: RequestInit = {}) =>
    f(url, { ...init, headers: { ...headers, ...(init.body ? { 'content-type': 'application/json' } : {}) }, signal: AbortSignal.timeout(15_000) });

  async function readSha(): Promise<{ list: AlertaManual[]; sha?: string }> {
    const r = await call(`${api}/contents/${path}?ref=${encodeURIComponent(opts.branch)}`);
    if (r.status === 404) return { list: [] };
    if (!r.ok) throw new Error(`GitHub respondió ${r.status} al leer`);
    const j = (await r.json()) as { content: string; sha: string };
    const v = validar(JSON.parse(Buffer.from(j.content, 'base64').toString('utf8')));
    return { list: v.ok ? v.alertas : [], sha: j.sha };
  }

  async function createBranch() {
    const repo = await call(api);
    if (!repo.ok) throw new Error(`GitHub respondió ${repo.status} al leer el repositorio`);
    const def = ((await repo.json()) as { default_branch: string }).default_branch;
    const ref = await call(`${api}/git/ref/heads/${encodeURIComponent(def)}`);
    if (!ref.ok) throw new Error(`GitHub respondió ${ref.status} al leer la rama ${def}`);
    const base = ((await ref.json()) as { object: { sha: string } }).object.sha;
    const c = await call(`${api}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${opts.branch}`, sha: base }) });
    if (!c.ok && c.status !== 422) throw new Error(`GitHub respondió ${c.status} al crear la rama ${opts.branch}`);
  }

  return {
    persistente: true,
    donde: `GitHub, rama "${opts.branch}" del repositorio`,
    async load() {
      const r = await readSha();
      sha = r.sha;
      return r.list;
    },
    async save(list, mensaje) {
      const put = () =>
        call(`${api}/contents/${path}`, {
          method: 'PUT',
          body: JSON.stringify({
            message: mensaje,
            content: Buffer.from(JSON.stringify(list, null, 1)).toString('base64'),
            branch: opts.branch,
            ...(sha ? { sha } : {}),
          }),
        });
      let r = await put();
      if (r.status === 404 || r.status === 422) {
        // 404/422: la rama no existe todavía (primera vez) o el sha quedó viejo.
        const body = await r.text();
        if (/branch/i.test(body)) await createBranch();
        sha = (await readSha()).sha;
        r = await put();
      } else if (r.status === 409) {
        sha = (await readSha()).sha;
        r = await put();
      }
      if (!r.ok) throw new Error(`GitHub respondió ${r.status} al guardar`);
      sha = ((await r.json()) as { content: { sha: string } }).content.sha;
    },
  };
}

export function storeFromEnv(env: Record<string, string | undefined> = process.env): EditorStore {
  const token = env.NUBENTO_GH_TOKEN?.trim();
  if (!token) return fileStore();
  return githubStore({ token, repo: env.NUBENTO_GH_REPO?.trim() || 'aalexandergonzalez5-lab/Nubento', branch: env.NUBENTO_GH_RAMA?.trim() || 'datos-priv' });
}

// ---------- acceso ----------

const sha256 = (s: string) => createHash('sha256').update(s).digest();
const SESION_MS = 12 * 3600_000;
const FALLOS_IP = 5;
const FALLOS_TOTAL = 30;
const BLOQUEO_MS = 15 * 60_000;

export interface Editor {
  /** Avisos cargados a mano, para sumar a /api/warnings. */
  features(): WarningFeature[];
  handle(req: Request): Promise<Response>;
  /** Termina cuando se leyó lo guardado (para los tests). */
  ready: Promise<void>;
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}

export function createEditor(opts: { clave?: string; store: EditorStore; onChange: () => void; now?: () => number }): Editor {
  const now = opts.now ?? Date.now;
  // Sin espacios ni saltos de línea en los bordes: es fácil que se cuelen al pegarla en Render.
  const raw = (opts.clave ?? '').trim();
  const clave = raw.length >= 8 ? raw : null;
  const motivo = clave ? null : raw ? `la clave tiene ${raw.length} caracteres y tienen que ser al menos 8` : 'falta la variable NUBENTO_PRIV_CLAVE';
  // La clave de firma cambia en cada arranque: si el servidor se reinicia, hay que volver a entrar.
  const firma = randomBytes(32);
  let alertas: AlertaManual[] = [];
  let feats: WarningFeature[] = [];
  let loadError: string | null = null;
  const fallos = new Map<string, { n: number; desde: number }>();
  let fallosTotal = { n: 0, desde: 0 };
  let deptosCache: string | null = null;

  const setAlertas = (list: AlertaManual[]) => {
    alertas = list;
    feats = aFeatures(list, now());
    opts.onChange();
  };

  const ready = opts.store
    .load()
    .then((list) => {
      if (list.length) setAlertas(list);
    })
    .catch((e) => {
      loadError = (e as Error).message;
    });

  const sign = (exp: number) => createHmac('sha256', firma).update(String(exp)).digest('base64url');
  const tokenOk = (req: Request) => {
    const m = /^Bearer (\d{10,16})\.([\w-]{43})$/.exec(req.headers.get('authorization') ?? '');
    if (!m || Number(m[1]) < now()) return false;
    const a = Buffer.from(m[2]);
    const b = Buffer.from(sign(Number(m[1])));
    return a.length === b.length && timingSafeEqual(a, b);
  };
  const ipOf = (req: Request) => (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'local';
  const bloqueado = (ip: string) => {
    const t = now();
    if (fallosTotal.n >= FALLOS_TOTAL && t - fallosTotal.desde < BLOQUEO_MS) return true;
    const f = fallos.get(ip);
    return !!f && f.n >= FALLOS_IP && t - f.desde < BLOQUEO_MS;
  };
  const fallo = (ip: string) => {
    const t = now();
    if (t - fallosTotal.desde >= BLOQUEO_MS) fallosTotal = { n: 0, desde: t };
    fallosTotal.n++;
    const f = fallos.get(ip);
    if (!f || t - f.desde >= BLOQUEO_MS) fallos.set(ip, { n: 1, desde: t });
    else f.n++;
    if (fallos.size > 1000) fallos.clear();
  };

  const estado = () => ({
    alertas,
    persistente: opts.store.persistente,
    guardado: opts.store.donde,
    error: loadError,
  });

  async function entrar(req: Request) {
    if (!clave) return json({ error: 'PRIV no está configurado en el servidor.' }, 503);
    const ip = ipOf(req);
    if (bloqueado(ip)) return json({ error: 'Demasiados intentos. Probá de nuevo en 15 minutos.' }, 429, { 'retry-after': '900' });
    let intento = '';
    try {
      intento = String(((await req.json()) as { clave?: unknown }).clave ?? '');
    } catch {
      /* cuerpo inválido = clave incorrecta */
    }
    if (!timingSafeEqual(sha256(intento), sha256(clave))) {
      fallo(ip);
      await new Promise((r) => setTimeout(r, 400));
      return json({ error: 'Clave incorrecta.' }, 401);
    }
    fallos.delete(ip);
    const vence = now() + SESION_MS;
    return json({ token: `${vence}.${sign(vence)}`, vence: new Date(vence).toISOString() });
  }

  return {
    features: () => feats.filter((f) => Date.parse(f.properties.expires!) > now()),
    ready,
    async handle(req) {
      const path = new URL(req.url).pathname;
      if (path === '/api/priv/estado' && req.method === 'GET') return json({ habilitado: !!clave, persistente: opts.store.persistente, motivo });
      if (path === '/api/priv/entrar') return req.method === 'POST' ? entrar(req) : json({ error: 'método' }, 405);
      if (!clave) return json({ error: 'PRIV no está configurado en el servidor.' }, 503);
      if (!tokenOk(req)) return json({ error: 'Sesión vencida o inválida: volvé a entrar.' }, 401);
      if (path === '/api/priv/deptos' && req.method === 'GET') {
        deptosCache ??= deptosGeoJson();
        return new Response(deptosCache, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, max-age=86400' } });
      }
      if (path === '/api/priv/alertas') {
        if (req.method === 'GET') {
          await ready;
          return json(estado());
        }
        if (req.method === 'PUT') {
          let body: unknown;
          try {
            body = ((await req.json()) as { alertas?: unknown }).alertas;
          } catch {
            return json({ error: 'JSON inválido.' }, 400);
          }
          const v = validar(body);
          if (!v.ok) return json({ error: v.error }, 400);
          try {
            await opts.store.save(v.alertas, `editor: ${v.alertas.length} alertas cargadas a mano`);
          } catch (e) {
            return json({ error: `No se pudo guardar: ${(e as Error).message}` }, 502);
          }
          loadError = null;
          setAlertas(v.alertas);
          return json(estado());
        }
        return json({ error: 'método' }, 405);
      }
      return json({ error: 'no existe' }, 404);
    },
  };
}
