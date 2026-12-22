/**
 * API de Nubento sobre Request/Response estándar (sin framework), para que el mismo
 * código corra en el servidor Node (server/index.ts) y en una función de Netlify
 * (netlify/functions/api.ts).
 *   GET /api/warnings  → WarningsResponse (ETag)
 *   GET /api/health
 *   /api/priv/*              → PRIV (acceso privado): por ahora, zonas de alerta cargadas a mano (ver server/editor.ts)
 *   GET /api/lugar?lat=&lon= → departamento/provincia del punto (límites IGN), sin registro
 *   GET /api/buscar?q= → localidades que coinciden (INDEC), para elegir tu lugar sin compartir la ubicación
 *   GET /api/radar           → radares, leyenda y estado de la fuente (RadarInfoResponse)
 *   GET /api/radar/cuadros?radares=RMA1,RMA2&producto=colmax&filtro=1 → barridos recientes (RadarFramesResponse)
 *   GET /api/radar/teselas/{producto}/{id}/{z}/{x}/{y}.png → teselas del barrido (pasan por acá, con caché)
 *   GET /api/satelite/cuadros · /api/satelite/teselas/nubes/{id}/{z}/{x}/{y}.png?tema=claro|oscuro · /api/satelite/punto?id=&lon=&lat=
 *   GET /api/satelite/topes?id= (topes que sobresalen y sus rayos) · /api/satelite/tormentas?id= (cada tormenta y sus señales)
 *   GET /api/satelite/inestabilidad · /api/satelite/teselas/cape/{id}/{z}/{x}/{y}.png (CAPE y LI del GOES-19, cielo despejado)
 *   GET /api/satelite/cuadros?vapor=1 · /api/satelite/teselas/{topes|vapor}/{id}/{z}/{x}/{y}.png (temperatura, vapor de agua)
 *   GET /api/satelite/lluvia (calibración con los radares) · /api/satelite/teselas/lluvia/{id}/{z}/{x}/{y}.png?v=
 *       → nubes del satélite GOES-19 (canal 13)
 *   GET /api/radar/topes?radares=RMA1,RMA2 → núcleos y topes del OHMC (volumen completo) de los últimos minutos,
 *                                            con granizo estimado por núcleo (POH, MESH aprox.; isotermas del GFS)
 *
 * Dos modos para los avisos del SMN:
 *  - polling: un proceso que vive siempre consulta cada feed con su intervalo (Node).
 *  - a pedido: sin procesos de fondo (funciones serverless); cada pedido actualiza
 *    los feeds vencidos, con un tope de espera para no pasarse del tiempo de la función.
 */
import { buscar, cercaDe, ciudadesGrandes } from './geo/buscar.ts';
import { cazarAhora, cazarDia, ordenar, type DatosCaza } from './caza.ts';
import { celdasRayos } from './celdas-rayos.ts';
import { createHash } from 'node:crypto';
import type { WarningFeature, WarningsResponse } from '../shared/warnings.ts';
import { PushService } from './push/index.ts';
import { distKm, stormsFor } from './push/reglas.ts';
import { estacionesDe, rayosDe, tormentasDe } from './inicio.ts';
import type { InicioResponse } from '../shared/inicio.ts';
import { esActual } from '../shared/rios.ts';
import { enAlerta } from '../src/rios/logic.ts';
import type { ModelStore } from './providers/modelos/index.ts';
import { SMN_FEEDS, SmnFeed, httpFetcher, type Fetcher } from './providers/smn/index.ts';
import { VECINOS, VecinoFeed } from './providers/vecinos/index.ts';
import { Rios } from './providers/rios/index.ts';
import { Sondeos, type BajarSondeos } from './providers/sondeos/index.ts';
import { sondeoCerca } from '../src/sondeos/nubi.ts';
import { Orilla } from './providers/rios/orilla.ts';
import type { Bajar } from './providers/estaciones/comun.ts';
import { PERIODOS } from '../shared/estaciones.ts';
import { Estaciones } from './providers/estaciones/index.ts';
import { placeAt } from './geo/zonas.ts';
import { WebMet, type Upstream } from './providers/webmet/index.ts';
import { GlmFeed, httpGlm, type GlmUpstream } from './providers/glm/index.ts';
import { countNear, SatTops } from './providers/goes/topes.ts';
import { abiProcess, GoesSat } from './providers/goes/index.ts';
import { SatDsi } from './providers/goes/dsi.ts';
import { SatStorms } from './providers/goes/tormentas.ts';
import { SatRain } from './providers/goes/lluvia.ts';
import { GfsIsotherms, type GfsUpstream } from './providers/gfs/index.ts';
import { addHail } from './estimar-granizo.ts';
import { LIGHTNING_WINDOWS } from '../shared/rayos.ts';
import { createEditor, storeFromEnv, type EditorStore } from './editor.ts';
import { createComentarios } from './comentarios.ts';
import { createAsistente, datosPara, iaDelEntorno, type IaConfig } from './asistente.ts';
import { cosZenith } from '../shared/sol.ts';
import { createEnciclopedia } from './enciclopedia.ts';
import { lugarDe, parecida } from './geo/lugar.ts';
import { TEMA_OK, continuar, entender, fechaLocal, type Entendido, norm } from '../src/asistente/entender.ts';
import { actividad, cotidiano, esActividad } from '../src/asistente/cotidiano.ts';
import { comparar, contestar, entendi, nombreDia, usaAhora } from '../src/asistente/experto.ts';
import { definiciones, explicar } from '../src/asistente/glosario.ts';
import { calcular } from '../src/inicio/astro.ts';
import { PREGUNTA_MAX, type Contexto, type NubiPedido, type Respuesta } from '../shared/nubi.ts';
import { textFileFromEnv, type TextFile as TF } from './github-file.ts';
import { Respaldo } from './providers/smn/respaldo.ts';
import type { TextFile } from './github-file.ts';

export interface ApiOptions {
  fetcher?: Fetcher;
  radarUpstream: Upstream;
  /** Rayos (GOES-19 GLM); por defecto, el bucket público de NOAA. */
  glmUpstream?: GlmUpstream;
  /** Para pruebas: imágenes del satélite sin red. */
  abi?: GoesSat;
  dsi?: SatDsi;
  /** Isotermas del GFS (para estimar granizo por tormenta); por defecto, el bucket público de NOAA. */
  gfsUpstream?: GfsUpstream;
  /** true: sondeo continuo (proceso persistente). false: actualización a pedido (serverless). */
  polling: boolean;
  /** Modo a pedido: cuánto esperar como mucho a los feeds antes de responder con lo que haya. */
  waitBudgetMs?: number;
  /** PRIV: clave de acceso (sin ella queda apagado) y dónde se guarda lo cargado. Por defecto, variables de entorno. */
  editor?: { clave?: string; store?: EditorStore };
  /** Dónde se guardan los comentarios (por defecto, comentarios/lista.json en datos-priv o en data/). */
  comentarios?: TF;
  /** Preguntas libres a Nubi; por defecto, variables de entorno. null: apagadas. */
  ia?: { cfg: IaConfig; fetch?: typeof fetch } | null;
  /** Con qué se busca en Wikipedia; sin esto, la búsqueda está apagada. */
  enciclopedia?: typeof fetch;
  /** Avisos oficiales de los países vecinos (con sondeo continuo). Sin esto, apagados. */
  vecinos?: Fetcher | null;
  /** Altura de los ríos (INA, DMH, SGB), con sondeo continuo. Sin esto, apagada. */
  rios?: Fetcher | null;
  /** Sondeos (globos meteorológicos), con actualización continua; `archivo`: dónde los guarda. Sin esto, apagados. */
  sondeos?: { bajar?: BajarSondeos; archivo?: string } | null;
  /** Estaciones meteorológicas de la región; `dir`: dónde guarda su historial. */
  estaciones?: { bajar: Bajar; dir?: string } | null;
  /** Dónde guardar el respaldo de grupos del SMN publicados con error (ver respaldo.ts). Sin esto, no hay respaldo. */
  respaldo?: TextFile | null;
  /** Pronóstico de tormentas de GFS, ECMWF e ICON (se baja solo con sondeo continuo). */
  modelos?: ModelStore | null;
  /** Notificaciones al celu: dónde guardar las suscripciones (cifradas). Sin esto, apagadas. */
  push?: { file: TextFile; secret?: string; url: string; selfUrl?: string } | null;
}

export interface Api {
  /** Responde un pedido de /api/*; null si la ruta no es de la API. */
  handle(req: Request): Promise<Response | null>;
}

const SAT_TILE_RE = /^\/api\/satelite\/teselas\/(nubes|lluvia|topes|vapor|cape)\/(\d{11})\/(\d{1,2})\/(\d{1,5})\/(\d{1,5})\.png$/;
const TILE_RE = /^\/api\/radar\/teselas\/([a-z][a-z0-9]{1,15})\/(\d{1,12})\/(\d{1,2})\/(\d{1,5})\/(\d{1,5})\.png$/;

/**
 * Caché en la CDN de Netlify (el servidor Node la ignora). `durable` la comparte entre
 * todos los nodos: casi todos los visitantes reciben la copia y la función corre poco.
 */
const cdn = (sMaxAge: number, swr: number) => ({
  'netlify-cdn-cache-control': `public, durable, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`,
});

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

export function createApi(opts: ApiOptions): Api {
  const fetcher = opts.fetcher ?? httpFetcher;
  const respaldo = opts.respaldo ? new Respaldo(opts.respaldo) : null;
  const feeds = SMN_FEEDS.map((c) => new SmnFeed(c, fetcher, c.kind === 'alerta' ? respaldo : null));
  const vecinos = opts.vecinos && opts.polling ? VECINOS.map((c) => new VecinoFeed(c, opts.vecinos!)) : [];
  const radar = new WebMet(opts.radarUpstream);
  const glm = new GlmFeed(opts.glmUpstream);
  const sat = opts.abi ?? new GoesSat();
  const gfs = new GfsIsotherms(opts.gfsUpstream);
  // Lluvia por satélite: el tipo (lluvia, nieve…) sale del perfil de temperatura del GFS.
  const satRain = new SatRain(sat, radar, () => gfs.current(), glm);
  // Tormentas fuertes: topes que sobresalen (tropopausa del GFS) y rayos del GLM.
  const satTops = new SatTops(sat, () => gfs.current(), glm);
  // Inestabilidad (CAPE, LI) del GOES-19: se baja solo mientras alguien la mira.
  const satDsi = opts.dsi ?? new SatDsi(opts.glmUpstream ?? httpGlm(), abiProcess().dsi);
  const satStorms = new SatStorms(sat, {
    tops: (id) => satTops.get(id),
    flashesBetween: (a, b) => glm.flashesBetween(a, b),
    longFlashes: () => (glm.latest() ? glm.longFlashes(30) : null),
    dsi: (lon, lat) => satDsi.value(lon, lat),
  });
  const waitBudgetMs = opts.waitBudgetMs ?? 7000;

  let snap: { json: string; etag: string } | null = null;
  const comentarios = createComentarios({
    file: opts.comentarios ?? textFileFromEnv('comentarios/lista.txt'),
    secret: process.env.NUBENTO_PUSH_SECRETO || process.env.NUBENTO_PRIV_CLAVE || process.env.NUBENTO_GH_TOKEN || 'nubento-local',
  });
  const nubi = opts.ia === undefined ? createAsistente(iaDelEntorno()) : createAsistente(opts.ia?.cfg ?? null, { fetch: opts.ia?.fetch });
  const enciclopedia = createEnciclopedia(opts.enciclopedia ?? null);
  const editor = createEditor({
    // NUBENTO_EDITOR_CLAVE: el nombre que tuvo un rato (17/12/2026).
    clave: opts.editor ? opts.editor.clave : (process.env.NUBENTO_PRIV_CLAVE ?? process.env.NUBENTO_EDITOR_CLAVE),
    store: opts.editor?.store ?? storeFromEnv(),
    extra: async (req, path) => {
      if (path !== '/api/priv/comentarios') return null;
      if (req.method === 'GET') return json({ comentarios: await comentarios.listar() }, 200, { 'cache-control': 'no-store' });
      if (req.method === 'DELETE') return json({ ok: await comentarios.borrar(new URL(req.url).searchParams.get('id') ?? '') }, 200, { 'cache-control': 'no-store' });
      return json({ error: 'método' }, 405);
    },
    onChange: () => rebuild(),
    historial: () => respaldo?.historial ?? [],
  });

  /** Lo último publicado (para las notificaciones). */
  let lastFeatures: WarningFeature[] = [];
  // ---------- notificaciones al celu ----------
  let glmAt = 0;
  const glmFresh = async () => {
    if (Date.now() - glmAt < 60_000) return;
    glmAt = Date.now();
    await glm.refresh(Date.now(), 30);
  };
  const orilla = new Orilla();
  const rios = opts.rios && opts.polling ? new Rios(opts.rios) : null;
  rios?.start();
  const sondeos = opts.sondeos && opts.polling ? new Sondeos(opts.sondeos.bajar, opts.sondeos.archivo) : null;
  void sondeos?.start();
  const estaciones = opts.estaciones && opts.polling ? new Estaciones(opts.estaciones.bajar, opts.estaciones.dir ?? null) : null;
  estaciones?.start();
  let estSnap: { at: number; json: string; etag: string } | null = null;
  async function estacionesRoute(req: Request, url: URL): Promise<Response> {
    if (!estaciones) return json({ error: 'Las estaciones no están disponibles en este servidor' }, 404);
    if (url.pathname === '/api/estaciones/historial') {
      // Solo estaciones que se están mostrando: no sirve para consultar cualquier cosa afuera.
      const e = estaciones.buscar(url.searchParams.get('id') ?? '');
      const dias = PERIODOS.find((x) => String(x) === url.searchParams.get('dias'));
      if (!e || !dias) return json({ error: 'No hay historial de esa estación' }, 404);
      try {
        return json(await estaciones.historial.get(e, dias), 200, { 'cache-control': 'public, max-age=300' });
      } catch (x) {
        return json({ error: (x as Error).message }, 502, { 'cache-control': 'no-store' });
      }
    }
    if (url.pathname !== '/api/estaciones') return json({ error: 'no existe' }, 404);
    if (!estSnap || Date.now() - estSnap.at > 60_000) {
      const r = estaciones.response();
      if (!r) return json({ error: 'cargando' }, 503, { 'retry-after': '5', 'cache-control': 'no-store' });
      const s = JSON.stringify(r);
      estSnap = { at: Date.now(), json: s, etag: '"e' + createHash('sha1').update(s).digest('base64url').slice(0, 20) + '"' };
    }
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60', etag: estSnap.etag };
    if (req.headers.get('if-none-match') === estSnap.etag) return new Response(null, { status: 304, headers });
    return new Response(estSnap.json, { status: 200, headers });
  }
  function sondeosRoute(url: URL): Response {
    if (!sondeos) return json({ error: 'Los sondeos no están disponibles en este servidor' }, 404);
    if (url.pathname === '/api/sondeos/perfil') {
      const p = sondeos.perfil(url.searchParams.get('id') ?? '', url.searchParams.get('t'));
      return p ? json(p, 200, { 'cache-control': 'public, max-age=300' }) : json({ error: 'No hay ese sondeo' }, 404);
    }
    if (url.pathname !== '/api/sondeos') return json({ error: 'no existe' }, 404);
    const r = sondeos.response();
    return r ? json(r, 200, { 'cache-control': 'public, max-age=60' }) : json({ error: 'cargando' }, 503, { 'retry-after': '10', 'cache-control': 'no-store' });
  }
  // La lista se arma como mucho una vez por minuto.
  let riosSnap: { at: number; json: string; etag: string } | null = null;

  async function riosRoute(req: Request, url: URL): Promise<Response> {
    if (!rios) return json({ error: 'La altura de los ríos no está disponible en este servidor' }, 404);
    if (url.pathname === '/api/rios/curva') {
      try {
        const c = await rios.curva(url.searchParams.get('id') ?? '');
        return c ? json(c, 200, { 'cache-control': 'public, max-age=300' }) : json({ error: 'Esa estación no tiene curva' }, 404);
      } catch (e) {
        return json({ error: (e as Error).message }, 502, { 'cache-control': 'no-store' });
      }
    }
    if (url.pathname !== '/api/rios') return json({ error: 'no existe' }, 404);
    if (!riosSnap || Date.now() - riosSnap.at > 60_000) {
      const r = rios.response();
      if (!r) return json({ error: 'cargando' }, 503, { 'retry-after': '10', 'cache-control': 'no-store' });
      const s = JSON.stringify(r);
      riosSnap = { at: Date.now(), json: s, etag: '"r' + createHash('sha1').update(s).digest('base64url').slice(0, 20) + '"' };
    }
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60', etag: riosSnap.etag };
    if (req.headers.get('if-none-match') === riosSnap.etag) return new Response(null, { status: 304, headers });
    return new Response(riosSnap.json, { status: 200, headers });
  }

  const nucleosCerca = async (lon: number, lat: number) => {
    const sites = (await radar.info()).radars;
    const codes = sites
      .map((r) => ({ r, km: distKm(lon, lat, r.lon, r.lat) }))
      .filter((x) => x.km <= x.r.rangeKm)
      .sort((a, b) => a.km - b.km)
      .slice(0, 3)
      .map((x) => x.r.code);
    if (!codes.length) return [];
    const tops = await radar.topes(codes);
    const grid = await gfs.get();
    if (grid) addHail(tops.records, sites, grid);
    return tops.records.flatMap((rec) => rec.cores.map((core) => ({ core, radar: rec.radar, time: rec.time })));
  };

  /** Todo lo de un lugar para la pantalla de inicio, en un solo pedido. No espera a lo que tarde: llega en el próximo. */
  async function inicioRoute(url: URL): Promise<Response> {
    const n = (k: string) => (url.searchParams.get(k) ? Math.round(Number(url.searchParams.get(k)) * 100) / 100 : NaN);
    const [lat, lon] = [n('lat'), n('lon')];
    if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return json({ error: 'lat/lon inválidos' }, 400);
    return json(await inicioDe(lat, lon, Date.now()), 200, { 'cache-control': 'public, max-age=45' });
  }

  /** `apuro`: espera menos a los datos del radar, que solo suman detalle. */
  async function inicioDe(lat: number, lon: number, now: number, apuro = false): Promise<InicioResponse> {
    const espera = <T>(p: Promise<T>, ms: number) => Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
    const nuevo = Promise.all([sat.refresh(), gfs.get(), glm.refresh(now, 30)]).catch(() => null);
    // Si los rayos y la imagen que ya hay son de hace muy poco, se contesta con eso; lo nuevo queda para el próximo pedido.
    const img = satStorms.get(null).time;
    const fresco = now - glm.latest() < 150_000 && glm.near(lon, lat).complete && !!img && now - Date.parse(img) < 20 * 60_000;
    if (!fresco) await espera(nuevo, Math.min(waitBudgetMs, 4000));
    const st = satStorms.get(null);
    const viene = st.time ? stormsFor(st.storms, lon, lat, 'todas').length > 0 : false;
    const cores = viene ? await espera(nucleosCerca(lon, lat), apuro ? 600 : 2500) : null;
    const hasta = glm.latest();
    const fl = hasta ? glm.flashesBetween(hasta - 30 * 60_000, hasta) : null;
    const ray = rayosDe(fl ?? [], lon, lat, hasta);
    const oficiales = estaciones?.oficiales(now) ?? [];
    return {
      ia: nubi.activo(),
      generado: new Date(now).toISOString(),
      ...estacionesDe(oficiales, lon, lat, now),
      tormentas: st.time ? { hora: st.time, lista: tormentasDe(st.storms, lon, lat, cores ?? []) } : null,
      rayos: hasta ? glm.near(lon, lat) : null,
      puntos: ray.puntos,
      rayosN: ray.n,
      total: {
        tormentas: st.time ? st.storms.filter((s) => s.flashes10 > 0).length : null,
        rayos: fl ? fl.length : null,
        estaciones: oficiales.length,
        riosAltos: (rios?.estaciones() ?? []).filter((e) => enAlerta(e) && esActual(e, now)).length,
      },
    };
  }

  /**
   * Pregunta escrita a Nubi, de lo que no gasta nada a lo que sí: reglas propias con nuestros datos, glosario, Wikipedia
   * (solo meteorología) y, si está prendida, la IA. La ubicación se redondea a ~1 km y no sale de este servidor.
   */
  /** Lo que manda la página de la pregunta anterior: se revisa, no se confía. */
  const contexto = (c: unknown): Contexto | undefined => {
    const x = c as Partial<Contexto> | null | undefined;
    if (!x || !Array.isArray(x.temas) || !Array.isArray(x.fechas)) return undefined;
    const l = x.lugar;
    const bien = l && typeof l.nombre === 'string' && l.nombre.length < 80 && Math.abs(l.lat) <= 90 && Math.abs(l.lon) <= 180;
    return { temas: x.temas.filter((t) => TEMA_OK.has(t)).slice(0, 3), fechas: x.fechas.filter((f) => typeof f === 'string' && /^20\d\d-\d\d-\d\d$/.test(f)).slice(0, 7), lugar: bien ? { nombre: l.nombre, lat: l.lat, lon: l.lon } : null, act: esActividad(x.act) ? x.act : undefined };
  };

  let celdasDe: { hasta: number; lista: ReturnType<typeof celdasRayos> } | null = null;
  /** «¿Qué tormenta cazo?»: cuál conviene mirar y desde dónde (server/caza.ts). */
  async function caza(y: Entendido, p: { lat: number; lon: number }, now: number): Promise<Respuesta> {
    const x: Entendido = { ...y, temas: ['potencial'] };
    const dia = x.fechas[0] && x.fechas[0] !== fechaLocal(now) ? x.fechas[0] : null;
    if (!dia) await inicioDe(p.lat, p.lon, now, true);
    const st = satStorms.get(null), hora = st.time ? Date.parse(st.time) : 0, hasta = glm.latest();
    const rayos = hasta && now - hasta < 10 * 60_000 ? glm.flashesBetween(hasta - 30 * 60_000, hasta) : null;
    if (rayos && !dia && celdasDe?.hasta !== hasta) celdasDe = { hasta, lista: celdasRayos(rayos, hasta) };
    const d: DatosCaza = {
      now, p, celdas: { hora: hasta, lista: rayos && !dia ? celdasDe!.lista : [] }, avisos: snap ? lastFeatures : null,
      sat: hora && now - hora < 40 * 60_000 ? { hora, lista: st.storms } : null,
      rayos,
      modelos: modelos ? (lon, lat) => modelos.point(lon, lat, now, 8) : null,
      pueblos: cercaDe, dia: (lon, lat, t) => cosZenith(lat, lon, t) > 0.05,
    };
    // El radar suma detalle (granizo) a las primeras; si tarda, se contesta sin él.
    if (!dia) {
      const cs = ordenar(d).slice(0, 3).map((e) => nucleosCerca(e.s.lon, e.s.lat));
      if (cs.length) d.nucleos = await Promise.race([Promise.all(cs.map((c) => c.catch(() => []))).then((r) => r.flat()), new Promise<undefined>((r) => setTimeout(() => r(undefined), 2500))]);
    }
    return {
      ...(dia ? cazarDia(d, dia, nombreDia(dia, now), ciudadesGrandes()) : cazarAhora(d)), entendi: entendi(x, now),
      ctx: { temas: x.temas, fechas: x.fechas, lugar: x.lugar }, seguir: dia ? ['¿Qué tormenta cazo ahora?', '¿Qué es una supercelda?'] : ['¿Y mañana?', '¿Qué parámetros severos hay?', '¿Qué es una supercelda?'],
    };
  }

  async function nubiRoute(req: Request): Promise<Response> {
    const b = (await req.json().catch(() => null)) as Partial<NubiPedido> | null;
    const r2 = (x: unknown) => (typeof x === 'number' ? Math.round(x * 100) / 100 : NaN);
    const aca = { lat: r2(b?.lat), lon: r2(b?.lon) };
    if (!(Math.abs(aca.lat) <= 90) || !(Math.abs(aca.lon) <= 180)) return json({ error: 'lat/lon inválidos' }, 400);
    const pregunta = typeof b?.pregunta === 'string' ? b.pregunta.replace(/\s+/g, ' ').trim() : '';
    if (pregunta.length < 3) return json({ error: 'Escribí un poco más.' }, 400);
    if (pregunta.length > PREGUNTA_MAX) return json({ error: `Máximo ${PREGUNTA_MAX} letras.` }, 400);
    const now = Date.now();
    const ok = (r: Respuesta) => json(r, 200, { 'cache-control': 'no-store' });
    const x0 = entender(pregunta, now, lugarDe), antes = contexto(b?.antes), x = continuar(x0, antes);
    // Cosas de todos los días: lo que pregunta, o lo que se venía hablando («¿y mañana?»).
    const act = x.concepto || x.ajena || x.sinLugar || x.pasado || x.lugar2 || ['potencial', 'ruta', 'aviso', 'rio', 'luna'].includes(x.temas[0]) ? null : (actividad(x0.lugar ? x0.n.replace(norm(x0.lugar.nombre), '') : x0.n, x0.temas) ?? (!x0.temas.length && x.temas[0] === 'plan' ? (antes?.act ?? 'plan') : x.temas[0] === 'plan' ? 'plan' : null));
    const p = x.lugar ? { lat: r2(x.lugar.lat), lon: r2(x.lugar.lon) } : aca;
    const pm = modelos ? modelos.point(p.lon, p.lat, now, 8) : null;
    const entrada = async () => ({
      now, p, inicio: await inicioDe(p.lat, p.lon, now, true), avisos: snap ? lastFeatures : null, modelos: pm, tormentas: satStorms.get(null), dia: cosZenith(p.lat, p.lon, now) > 0,
    });

    if (sondeos && !x.concepto && !x.ajena && !x.sinLugar && /\b(radio)?sondeos?\b|\bskew\b|globos? meteorologic/.test(x0.n)) {
      const r = sondeoCerca(sondeos.response(now), p, now, (id, t) => sondeos.perfil(id, t));
      return ok({ ...r, entendi: x.lugar ? `Sondeo · ${x.lugar.nombre}` : 'Sondeo' });
    }
    if (x.concepto) {
      const ts = x.ajena ? [] : definiciones(pregunta);
      if (ts.length) return ok(explicar(ts, pm?.models.flatMap((m) => m.days.filter((d) => d.date === fechaLocal(now))) ?? []));
    } else if (act || (x.temas.length && !(x.dudosa && nubi.activo()))) {
      const astro = x.temas[0] === 'sol' || x.temas[0] === 'luna' ? calcular(p.lat, p.lon, now) : null;
      if (x.temas[0] === 'potencial' && !x.sinLugar && !x.pasado) return ok(await caza(x, p, now));
      // Lo de mañana en adelante no necesita el satélite ni los rayos: se contesta sin esperarlos.
      const de = async (q: { lat: number; lon: number }) => ({
        now, p: q, inicio: (act ? !x.fechas.length || x.ahora || x.fechas.includes(fechaLocal(now)) : usaAhora(x, now)) ? await inicioDe(q.lat, q.lon, now, true) : null, avisos: snap ? lastFeatures : null, modelos: modelos ? modelos.point(q.lon, q.lat, now, 8) : null,
        tormentas: satStorms.get(null), dia: cosZenith(q.lat, q.lon, now) > 0, rios: rios?.estaciones() ?? null, astro,
      });
      if (x.lugar && x.lugar2) {
        const [a, c] = await Promise.all([de(p), de({ lat: r2(x.lugar2.lat), lon: r2(x.lugar2.lon) })]);
        return ok(comparar(x, a, c));
      }
      const r = act ? cotidiano(act, x, await de(p)) : contestar(x, await de(p));
      const otra = x.sinLugar ? parecida(x.sinLugar) : null;
      return ok(otra ? { ...r, texto: `¿Quisiste decir ${otra}?`, seguir: [pregunta.replace(x.sinLugar!, otra)] } : r);
    } else if (!x.temas.length) {
      // «cape», «mammatus»: la palabra sola también vale.
      const ts = x.ajena ? [] : definiciones(pregunta, 1);
      if (ts.length && !x.dudosa) return ok(explicar(ts, []));
    }

    const h = await enciclopedia(pregunta);
    const link = h ? [{ texto: `${h.titulo} en Wikipedia`, url: h.url }] : undefined;
    if (h && x.concepto) return ok({ titulo: h.titulo, texto: h.texto, fuente: 'De Wikipedia, con licencia CC BY-SA 4.0. No es una fuente oficial.', links: link });
    let porque = '';
    if (nubi.activo()) {
      const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'x';
      const r = await nubi.preguntar(pregunta, `${p.lat},${p.lon}`, ip, async () => `${datosPara(await entrada())}${h ? `\nENCICLOPEDIA (Wikipedia, «${h.titulo}»): ${h.texto}` : ''}`);
      if ('texto' in r.body)
        return ok({
          titulo: 'Nubi dice', texto: r.body.texto, links: link,
          fuente: `Redactado por una IA con los datos de Nubento${h ? ' y Wikipedia' : ''}: puede equivocarse. Ante una alerta, valen los avisos oficiales.${r.body.ajenos ? ' Ojo: hay valores que no salen de nuestros datos; tomalos como información general.' : ''}`,
        });
      porque = r.body.error;
    }
    if (h) return ok({ titulo: h.titulo, texto: h.texto, fuente: 'Es lo más parecido que encontré en Wikipedia (CC BY-SA 4.0). No es una fuente oficial.', links: link });
    return ok({
      titulo: 'Esa no la sé contestar', texto: porque || 'Probá con algo de estas, o decímelo de otra forma.',
      fuente: 'Contesto sobre el tiempo y los planes de todos los días.', seguir: ['¿Hoy se come asado?', '¿Va a llover?', '¿Llevo campera?', '¿Cómo viene el finde?'],
    });
  }

  const push = opts.push
    ? new PushService({
        file: opts.push.file,
        secret: opts.push.secret,
        url: opts.push.url,
        features: () => lastFeatures,
        storms: async () => {
          const wait = (p: Promise<unknown>, ms: number) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
          await wait(Promise.all([sat.refresh(), gfs.get(), glmFresh(), satDsi.refresh(Date.now())]), 30_000);
          return satStorms.get(null).storms;
        },
        near: async (lon, lat) => {
          await glmFresh();
          return glm.near(lon, lat);
        },
        // Radares que cubren el punto (hasta 3, los más cercanos), con el granizo estimado como en /api/radar/topes.
        cores: nucleosCerca,
        rios: () => rios?.estaciones() ?? [],
        estaciones: () => estaciones?.oficiales() ?? [],
        orilla: (lon, lat) => orilla.km(lon, lat),
        modelos: opts.modelos ? (lon, lat) => opts.modelos!.point(lon, lat) : undefined,
        log: (m) => console.log(m),
      })
    : null;
  if (push && opts.polling) push.start(opts.push?.selfUrl);
  const modelos = opts.modelos ?? null;
  if (modelos && opts.polling) modelos.start();

  async function pushRoute(req: Request, path: string): Promise<Response> {
    if (!push) return json({ error: 'Las notificaciones no están disponibles en este servidor' }, 503);
    if (path === '/api/push/clave' && req.method === 'GET') return json(push.status(), 200, { 'cache-control': 'no-store' });
    if (req.method !== 'POST') return new Response(null, { status: 405 });
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return json({ error: 'Pedido inválido' }, 400);
    }
    if (path === '/api/push/alta') {
      const r = await push.subscribe(body);
      return json(r, 'error' in r ? 400 : 200, { 'cache-control': 'no-store' });
    }
    if (path === '/api/push/baja') return json(await push.unsubscribe(body.endpoint), 200, { 'cache-control': 'no-store' });
    if (path === '/api/push/silencio') return json(await push.silence(body.endpoint), 200, { 'cache-control': 'no-store' });
    if (path === '/api/push/prueba') return json(await push.test(body.endpoint), 200, { 'cache-control': 'no-store' });
    return new Response(null, { status: 404 });
  }

  function rebuild() {
    // No publicar un snapshot parcial: esperar a que cada feed haya terminado su primer intento.
    if (!feeds.every((f) => f.status.lastSuccess || f.status.error)) return;
    // ACP primero: son los más urgentes y se dibujan arriba.
    // Después, lo cargado a mano en el editor de alertas (marcado como manual).
    const features = [...feeds.flatMap((f) => f.features), ...editor.features(), ...vecinos.flatMap((v) => v.features())].map((f, i) => ({ ...f, id: i }));
    lastFeatures = features;
    const body: WarningsResponse = {
      generatedAt: new Date().toISOString(),
      license: 'Avisos de Argentina: Servicio Meteorológico Nacional (SMN), CC BY 4.0. Los de otros países, del organismo oficial que figura en cada uno',
      sources: [...feeds, ...vecinos].map((f) => f.status),
      data: { type: 'FeatureCollection', features },
    };
    const s = JSON.stringify(body);
    snap = { json: s, etag: '"' + createHash('sha1').update(s).digest('base64url').slice(0, 20) + '"' };
  }

  // Un refresco en curso por feed: pedidos simultáneos esperan el mismo.
  const inflight = new Map<SmnFeed, Promise<void>>();
  function refresh(f: SmnFeed): Promise<void> {
    let p = inflight.get(f);
    if (!p) {
      p = f.refresh().finally(() => {
        inflight.delete(f);
        rebuild();
      });
      inflight.set(f, p);
    }
    return p;
  }

  if (opts.polling) {
    for (const f of feeds) {
      const tick = async () => {
        await refresh(f);
        setTimeout(tick, f.cfg.intervalMs).unref();
      };
      void tick();
    }
  }

  // Los países vecinos van aparte: si uno no responde, los avisos del SMN salen igual.
  for (const v of vecinos) {
    const tick = async () => {
      await v.refresh();
      rebuild();
      setTimeout(tick, v.intervalMs).unref();
    };
    void tick();
  }

  /** Modo a pedido: actualiza los feeds vencidos; si tardan más que el tope, sigue con lo que haya. */
  async function freshEnough() {
    const now = Date.now();
    const due = feeds.filter((f) => !f.status.lastAttempt || now - Date.parse(f.status.lastAttempt) >= f.cfg.intervalMs);
    if (!due.length) return;
    // Lo que no termine a tiempo sigue en segundo plano; su caché de CAP sirve para el próximo pedido.
    await Promise.race([Promise.all(due.map(refresh)), new Promise((r) => setTimeout(r, waitBudgetMs))]);
  }

  async function warnings(req: Request): Promise<Response> {
    if (!opts.polling) await freshEnough();
    if (!snap) return json({ error: 'cargando' }, 503, { 'retry-after': '3', 'cache-control': 'no-store' });
    const headers = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=30',
      ...cdn(30, 60),
      etag: snap.etag,
    };
    if (req.headers.get('if-none-match') === snap.etag) return new Response(null, { status: 304, headers });
    return new Response(snap.json, { status: 200, headers });
  }

  async function radarRoute(url: URL): Promise<Response> {
    const path = url.pathname;
    try {
      if (path === '/api/radar') {
        const i = await radar.info();
        // Sin radares (la fuente no contesta) no se guarda: apenas vuelva, tiene que verse.
        return json(i, 200, i.radars.length ? { 'cache-control': 'public, max-age=300', ...cdn(300, 600) } : { 'cache-control': 'no-store' });
      }
      if (path === '/api/radar/cuadros') {
        const codes = (url.searchParams.get('radares') ?? '')
          .split(',')
          .map((c) => c.trim().toUpperCase())
          .filter((c) => /^[A-Z0-9]{1,10}$/.test(c));
        const producto = url.searchParams.get('producto') ?? undefined;
        const filtro = url.searchParams.get('filtro') !== '0';
        const alcance = url.searchParams.get('alcance') === 'largo' ? 'largo' : 'normal';
        const historia = Number(url.searchParams.get('min')) || undefined;
        const acum24 = url.searchParams.get('acum') === '24';
        return json(await radar.framesFor(codes, producto, filtro, alcance, historia, acum24), 200, { 'cache-control': 'public, max-age=60', ...cdn(60, 60) });
      }
      if (path === '/api/radar/topes') {
        const codes = (url.searchParams.get('radares') ?? '')
          .split(',')
          .map((c) => c.trim().toUpperCase())
          .filter((c) => /^[A-Z0-9]{1,10}$/.test(c));
        const tops = await radar.topes(codes);
        if (tops.records.some((r) => r.cores.some((c) => c.topM !== null))) {
          const grid = await gfs.get();
          if (grid) {
            addHail(tops.records, (await radar.info()).radars, grid);
            tops.gfs = { run: grid.run, valid: grid.valid };
          }
        }
        return json(tops, 200, { 'cache-control': 'public, max-age=60', ...cdn(60, 60) });
      }
      const m = TILE_RE.exec(path);
      if (m) {
        const [id, z, x, y] = m.slice(2).map(Number);
        if (z > 12 || x >= 2 ** z || y >= 2 ** z) return new Response(null, { status: 400 });
        const t = await radar.tile(m[1], id, z, x, y);
        if (t.status !== 200 || !t.body) {
          return new Response(null, { status: t.status === 404 ? 404 : 502, headers: { 'cache-control': 'public, max-age=60' } });
        }
        // El barrido de un id no cambia nunca: la tesela se puede guardar mucho tiempo.
        return new Response(new Uint8Array(t.body), {
          status: 200,
          headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400, immutable' },
        });
      }
      return new Response(null, { status: 404 });
    } catch (e) {
      return json({ error: (e as Error).message }, 502);
    }
  }

  function lugar(url: URL): Response {
    // Se redondea a ~1 km: alcanza para nombrar el departamento y no se guarda ni se registra.
    const q = url.searchParams;
    const lat = Math.round(Number(q.get('lat')) * 100) / 100;
    const lon = Math.round(Number(q.get('lon')) * 100) / 100;
    if (q.get('lat') === null || q.get('lon') === null || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return json({ error: 'lat/lon inválidos' }, 400);
    }
    return json({ lugar: placeAt(lon, lat), fuente: 'Límites: IGN vía Georef (datos.gob.ar)' }, 200, { 'cache-control': 'public, max-age=86400' });
  }

  /** Rayos: se actualizan a pedido (máximo cada 20 s); si tarda más que el tope, se responde con lo que haya. */
  async function rayos(url: URL): Promise<Response> {
    const w = Number(url.searchParams.get('min') ?? 15);
    const windowMin = (LIGHTNING_WINDOWS as readonly number[]).includes(w) ? w : 15;
    await Promise.race([glm.refresh(Date.now(), windowMin), new Promise((r) => setTimeout(r, waitBudgetMs))]);
    const body = glm.snapshot(windowMin);
    if (!body.latest) return json(body, body.source.ok ? 200 : 502, { 'cache-control': 'no-store' });
    return json(body, 200, { 'cache-control': 'public, max-age=20', ...cdn(20, 40) });
  }

  /** Satélite (nubes, canal 13): lista de imágenes, teselas pintadas y valor de un punto. */
  async function satelite(url: URL): Promise<Response> {
    const path = url.pathname;
    if (path === '/api/satelite/cuadros') {
      // ?vapor=1: quien pide también mira el vapor de agua (se baja solo mientras alguien lo mira).
      const vapor = url.searchParams.get('vapor') === '1';
      await Promise.race([vapor ? sat.wantVapor() : sat.refresh(), new Promise((r) => setTimeout(r, Math.max(waitBudgetMs, 12_000)))]);
      const body = sat.frames();
      // Alguien mira el satélite: la lluvia estimada se calibra de fondo (sin esperarla), así al prenderla o tocar
      // un punto ya está. Es la misma comparación de cada 20 min que se hacía recién al pedir la capa.
      if (body.frames.length) {
        void satRain.update().catch(() => undefined);
        void gfs.get().catch(() => undefined);
      }
      const age = vapor ? 30 : 60;
      return json(body, body.frames.length ? 200 : 502, body.frames.length ? { 'cache-control': `public, max-age=${age}`, ...cdn(age, age) } : { 'cache-control': 'no-store' });
    }
    if (path === '/api/satelite/lluvia') {
      // Primero la imagen; después la comparación con los radares (la primera vez tarda: ~50 teselas de radar).
      await Promise.race([sat.refresh(), new Promise((r) => setTimeout(r, Math.max(waitBudgetMs, 12_000)))]);
      await Promise.race([Promise.all([satRain.update(), gfs.get()]), new Promise((r) => setTimeout(r, 25_000))]);
      const g = gfs.current();
      return json({ ...satRain.info, v: satRain.curveVersion, gfs: g ? { run: g.run, valid: g.valid } : null }, 200, { 'cache-control': 'public, max-age=60' });
    }
    if (path === '/api/satelite/inestabilidad') {
      await Promise.race([satDsi.refresh(), new Promise((r) => setTimeout(r, Math.max(waitBudgetMs, 12_000)))]);
      const body = satDsi.info();
      return json(body, body.id ? 200 : 502, body.id ? { 'cache-control': 'public, max-age=60' } : { 'cache-control': 'no-store' });
    }
    if (path === '/api/satelite/tormentas') {
      // Cada tormenta vista por satélite, con sus señales (topes, U fría, salto de rayos) y su seguimiento.
      const id = url.searchParams.get('id');
      const wait = (p: Promise<unknown>, ms: number) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
      await wait(Promise.all([sat.refresh(), gfs.get(), glm.refresh(Date.now(), 30), satDsi.refresh(Date.now())]), Math.max(waitBudgetMs, 12_000));
      return json(satStorms.get(id && /^\d{11}$/.test(id) ? id : null), 200, { 'cache-control': 'public, max-age=60' });
    }
    if (path === '/api/satelite/topes') {
      const id = url.searchParams.get('id');
      const wait = (p: Promise<unknown>, ms: number) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
      await wait(Promise.all([sat.refresh(), gfs.get(), glm.refresh(Date.now(), 15)]), Math.max(waitBudgetMs, 12_000));
      const body = satTops.get(id && /^\d{11}$/.test(id) ? id : null);
      return json(body, 200, { 'cache-control': 'public, max-age=60' });
    }
    if (path === '/api/satelite/punto') {
      // Todo lo que se sabe de un punto fuera del radar: tope de la nube, lluvia estimada, tipo de precipitación
      // (GFS), rayos a menos de 10 km (GLM) y tope que sobresale cerca (Bedka 2010). `t`: hora del cuadro (ms).
      const q = url.searchParams;
      const lon = Number(q.get('lon')), lat = Number(q.get('lat'));
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) return json({ error: 'lat/lon inválidos' }, 400);
      const now = Date.now();
      const t = Math.min(now, Number(q.get('t')) || now);
      void gfs.get();
      // Rayos: solo hay de la última media hora.
      if (now - t < 35 * 60_000) await Promise.race([Promise.all([glm.refresh(now, 15), satDsi.refresh(now)]), new Promise((r) => setTimeout(r, 4000))]);
      let id = q.get('id') ?? '';
      if (!/^\d{11}$/.test(id)) {
        const fs = sat.frames().frames;
        id = '';
        for (const f of fs) if (Date.parse(f.time) <= t + 5 * 60_000) id = f.id;
        if (!id && fs.length) id = fs[fs.length - 1].id;
      }
      const end = Math.min(t, glm.latest() || t);
      const fl = glm.flashesBetween(end - 15 * 60_000, end);
      let rayos: { n: number; windowMin: number; lastMin: number | null } | null = null;
      if (fl) {
        const near = fl.filter((x) => countNear([x], lon, lat, 10) > 0);
        const last = near.reduce((m, x) => Math.max(m, x.t), 0);
        rayos = { n: near.length, windowMin: 15, lastMin: last ? Math.round((end - last) / 6000) / 10 : null };
      }
      let ot: { btK: number; anvilK: number; flashes: number | null; km: number; uv: { diffK: number; km: number } | null } | null = null;
      if (id) {
        const cos = Math.cos((lat * Math.PI) / 180);
        for (const x of satTops.get(id).tops) {
          const km = Math.hypot((x.lon - lon) * 111.32 * cos, (x.lat - lat) * 111.32);
          if (km <= 15 && (!ot || km < ot.km)) ot = { btK: x.btK, anvilK: x.anvilK, flashes: x.flashes, km: Math.round(km), uv: x.uv ? { diffK: x.uv.diffK, km: x.uv.km } : null };
        }
      }
      return json({ frame: id || null, tC: id ? sat.value(id, lon, lat) : null, wvC: id ? sat.vaporValue(id, lon, lat) : null, dsi: now - t < 35 * 60_000 ? satDsi.value(lon, lat) : null, tend: id ? sat.topTrend(id, lon, lat) : null, rr: id ? satRain.value(id, lon, lat, q.get('todo') === '1') : null, tipo: satRain.typeAt(lon, lat), rayos, ot }, 200, { 'cache-control': 'public, max-age=30' });
    }
    const m = SAT_TILE_RE.exec(path);
    if (m) {
      const [z, x, y] = m.slice(3).map(Number);
      if (z > 10 || x >= 2 ** z || y >= 2 ** z) return new Response(null, { status: 400 });
      const t = m[1] === 'cape' ? satDsi.tile(m[2], z, x, y) : m[1] === 'lluvia' ? satRain.tile(m[2], z, x, y, url.searchParams.get('todo') === '1') : sat.tile(m[1] === 'topes' || m[1] === 'vapor' ? m[1] : 'nubes', m[2], z, x, y, url.searchParams.get('tema') === 'claro' ? 'claro' : 'oscuro');
      if (t.status === 204) return new Response(null, { status: 204, headers: { 'cache-control': 'public, max-age=86400' } });
      if (!t.body) return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
      // Lluvia por satélite con los rayos de esa hora todavía incompletos: se vuelve a pedir en un rato.
      const partial = 'partial' in t && t.partial;
      return new Response(new Uint8Array(t.body), { status: 200, headers: { 'content-type': 'image/png', 'cache-control': partial ? 'public, max-age=120' : 'public, max-age=86400, immutable' } });
    }
    return new Response(null, { status: 404 });
  }

  return {
    async handle(req) {
      const url = new URL(req.url);
      const path = url.pathname;
      if (path.startsWith('/api/priv/')) return editor.handle(req);
      if (path === '/api/comentarios' && req.method === 'POST') {
        const body = await req.json().catch(() => null);
        // La IP solo se usa en memoria para el freno; no se guarda.
        const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'x';
        const r = await comentarios.publicar(body, ip);
        return json(r.body, r.status, { 'cache-control': 'no-store' });
      }
      if (path === '/api/nubi' && req.method === 'POST') return nubiRoute(req);
      if (path.startsWith('/api/push/')) return pushRoute(req, path);
      if (path === '/api/modelos/punto') {
        if (!modelos) return json({ error: 'Los modelos no están disponibles en este servidor' }, 503);
        const lon = Math.round(Number(url.searchParams.get('lon')) * 100) / 100, lat = Math.round(Number(url.searchParams.get('lat')) * 100) / 100;
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) return json({ error: 'lat/lon inválidos' }, 400);
        return json(modelos.point(lon, lat), 200, { 'cache-control': 'public, max-age=300' });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return path.startsWith('/api/') ? new Response(null, { status: 405 }) : null;
      if (path === '/api/radar' || path.startsWith('/api/radar/')) return radarRoute(url);
      if (path === '/api/warnings') return warnings(req);
      if (path === '/api/lugar') return lugar(url);
      if (path === '/api/inicio') return inicioRoute(url);
      if (path === '/api/buscar') {
        const q = (url.searchParams.get('q') ?? '').slice(0, 60);
        return json({ lugares: buscar(q), fuente: 'Localidades censales del INDEC vía Georef (datos.gob.ar), CC BY 4.0' }, 200, { 'cache-control': 'public, max-age=86400' });
      }
      if (path === '/api/estaciones' || path.startsWith('/api/estaciones/')) return estacionesRoute(req, url);
      if (path === '/api/sondeos' || path.startsWith('/api/sondeos/')) return sondeosRoute(url);
      if (path === '/api/rios' || path.startsWith('/api/rios/')) return riosRoute(req, url);
      if (path === '/api/rayos') return rayos(url);
      if (path === '/api/rayos/cerca') {
        // Rayos cerca de un punto (la ubicación del usuario, redondeada a ~1 km; no se guarda).
        const lon = Math.round(Number(url.searchParams.get('lon')) * 100) / 100, lat = Math.round(Number(url.searchParams.get('lat')) * 100) / 100;
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) return json({ error: 'lat/lon inválidos' }, 400);
        await Promise.race([glm.refresh(Date.now(), 30), new Promise((r) => setTimeout(r, waitBudgetMs))]);
        return json(glm.near(lon, lat), 200, { 'cache-control': 'public, max-age=20' });
      }
      if (path === '/api/rayos/largos') {
        // Rayos largos y megarrayos (100 km o más) de la última media hora.
        await Promise.race([glm.refresh(Date.now(), 30), new Promise((r) => setTimeout(r, waitBudgetMs))]);
        return json(glm.longFlashes(30), 200, { 'cache-control': 'public, max-age=30' });
      }
      if (path.startsWith('/api/satelite/')) return satelite(url);
      if (path === '/api/health') return json({ ok: true, sources: [...feeds.map((f) => f.status), ...vecinos.map((v) => v.status), radar.status, glm.status, sat.status] }, 200, { 'cache-control': 'no-store' });
      if (path.startsWith('/api/')) return json({ error: 'no existe' }, 404);
      return null;
    },
  };
}
