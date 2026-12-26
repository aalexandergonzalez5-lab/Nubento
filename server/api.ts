/**
 * API de Nubento sobre Request/Response estándar (sin framework), para que el mismo
 * código corra en el servidor Node (server/index.ts) y en una función de Netlify
 * (netlify/functions/api.ts).
 *   GET /api/warnings  → WarningsResponse (ETag)
 *   GET /api/health
 *   /api/priv/*              → PRIV (acceso privado): por ahora, zonas de alerta cargadas a mano (ver server/editor.ts)
 *   GET /api/lugar?lat=&lon= → departamento/provincia del punto (límites IGN) o localidad vecina más cercana, sin registro
 *   GET /api/buscar?q= → localidades de Argentina, Chile, Uruguay, Paraguay y el sur de Brasil, para elegir tu lugar sin compartir la ubicación
 *   GET /api/lluvia/cuadros?producto=lluvia|acum1|acum3|acum24&min=120 → imágenes de lluvia estimada
 *   GET /api/lluvia/teselas/{producto}/{id}/{z}/{x}/{y}.png → teselas con el valor codificado (shared/lluvia.ts)
 *   GET /api/satelite/cuadros · /api/satelite/teselas/{foto|ir}/{id}/{z}/{x}/{y}.png (con el valor codificado) · /api/satelite/punto?id=&lon=&lat=
 *   GET /api/satelite/topes?id= (topes que sobresalen y sus rayos) · /api/satelite/tormentas?id= (cada tormenta y sus señales)
 *   GET /api/satelite/inestabilidad · /api/satelite/teselas/cape/{id}/{z}/{x}/{y}.png (CAPE y LI del GOES-19, cielo despejado)
 *   GET /api/satelite/mapa3d · /mapa3d/ir?id=&paso=1|2 · /mapa3d/nubes?t= (las nubes de toda la zona, para volar en 3D)
 *   GET /api/satelite/cuadros?vapor=1 · /api/satelite/teselas/wv/{id}/{z}/{x}/{y}.png (vapor de agua)
 *
 * Dos modos para los avisos del SMN:
 *  - polling: un proceso que vive siempre consulta cada feed con su intervalo (Node).
 *  - a pedido: sin procesos de fondo (funciones serverless); cada pedido actualiza
 *    los feeds vencidos, con un tope de espera para no pasarse del tiempo de la función.
 */
import { MOV_MAX_MS } from '../shared/movimiento.ts';
import { Movimientos } from './movimiento.ts';
import { limpiarSiempre } from './limpieza.ts';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { FUENTE_LUGARES, buscar, cercaDe, ciudadesGrandes, dondeQueda, vecinaDe } from './geo/buscar.ts';
import { cazarAhora, cazarDia, type DatosCaza } from './caza.ts';
import { vientoDeMapas } from './viento-rumbo.ts';
import { createHash } from 'node:crypto';
import type { WarningFeature, WarningsResponse } from '../shared/warnings.ts';
import { PushService } from './push/index.ts';
import { distKm, distToHull } from './push/reglas.ts';
import { LLEGA_KM } from './push/seguimiento.ts';
import type { EstacionMeteo } from '../shared/estaciones.ts';
import { DIAS_CURVA } from '../shared/rios.ts';
import { estacionesDe, rayosDe, severasDe, sondeoDe, tormentasDe } from './inicio.ts';
import type { InicioResponse } from '../shared/inicio.ts';
import { esActual } from '../shared/rios.ts';
import { enAlerta } from '../src/rios/logic.ts';
import type { ModelStore } from './providers/modelos/index.ts';
import type { Sinoptica } from './providers/sinoptica/index.ts';
import { SMN_FEEDS, SmnFeed, httpFetcher, type Fetcher } from './providers/smn/index.ts';
import { VECINOS, VecinoFeed } from './providers/vecinos/index.ts';
import { Rios } from './providers/rios/index.ts';
import { Clima, bajarClima } from './providers/clima.ts';
import { MapasDelClima, bajarMapa } from './providers/mapas-clima.ts';
import { HistoriaClima, bajarParte } from './providers/historia-clima.ts';
import { Campo, trabajoAparte } from './providers/campo/index.ts';
import { httpNet } from './providers/modelos/fuentes.ts';
import { Sondeos, type BajarSondeos } from './providers/sondeos/index.ts';
import { anterior, contestarSondeo, datosSondeo, esDelSondeo, sondeoCerca } from '../src/sondeos/nubi.ts';
import { Orilla } from './providers/rios/orilla.ts';
import type { Bajar } from './providers/estaciones/comun.ts';
import { PERIODOS } from '../shared/estaciones.ts';
import { PERIODOS_TOP } from '../shared/tops.ts';
import { Estaciones } from './providers/estaciones/index.ts';
import { placeAt } from './geo/zonas.ts';
import { GlmFeed, httpGlm, type GlmUpstream } from './providers/glm/index.ts';
import { HistoriaAvisos } from './avisos-historia.ts';
import { HistoriaRayos } from './providers/glm/historia.ts';
import { HistoriaLargos } from './providers/glm/historia-largos.ts';
import { Seguidor } from './seguir.ts';
import { Relieve } from './relieve.ts';
import { cieloDe } from './cielo.ts';
import { velocidad } from '../shared/con-la-nube.ts';
import { SatNubes } from './providers/goes/nubes.ts';
import { RADIOS } from '../shared/relieve.ts';
import { SAT_REGION } from '../shared/satelite.ts';
import { HistoriaSat } from './providers/goes/historia.ts';
import { countNear, SatTops } from './providers/goes/topes.ts';
import { Incendios } from './providers/goes/incendios.ts';
import { abiProcess, GoesSat } from './providers/goes/index.ts';
import { CAMPOS, type CampoId } from '../shared/campos.ts';
import type { VientosSat } from './providers/goes/vientos.ts';
import { SatDsi } from './providers/goes/dsi.ts';
import { crearRiesgo } from './riesgo.ts';
import { RiesgoHistoria } from './riesgo-historia.ts';
import { Potenciales, potencialEn } from './potencial.ts';
import { nucleoCerca, nucleosDe, riesgoVivo, vivoEn, type Nucleo } from './nucleos.ts';
import { crearPeligros } from './peligros.ts';
import { preparar, type Contexto as Evidencias } from './evidencia.ts';
import { cartaDe } from '../shared/sinoptica.ts';
import { SatStorms } from './providers/goes/tormentas.ts';
import { idTime, SatRain } from './providers/lluvia/index.ts';
import { cuadroDe, DIA_MIN } from '../shared/historia.ts';
import { isRain, RR_HISTORY } from '../shared/lluvia.ts';
import { bulboHumedo, ptypeOf, TW_FRIO } from '../shared/tipo-precip.ts';
import { GfsIsotherms, nivelesAt, ptypeAt, type GfsUpstream } from './providers/gfs/index.ts';
import { LIGHTNING_WINDOWS } from '../shared/rayos.ts';
import { createEstadisticas } from './estadisticas.ts';
import { createEditor, storeFromEnv, type EditorStore } from './editor.ts';
import type { Medidor } from './medidor.ts';
import { PAGAS, type FuentePriv, type Nivel, type ResumenPriv } from '../shared/accesos.ts';
import { createComentarios } from './comentarios.ts';
import { createAsistente, datosPara, iaDelEntorno, type IaConfig } from './asistente.ts';
import { cosZenith } from '../shared/sol.ts';
import { createEnciclopedia } from './enciclopedia.ts';
import { createFuentes, juntar, lecturas } from './fuentes.ts';
import { createComunidad, type OpcionesComunidad } from './comunidad/index.ts';
import { lugarDe, parecida } from './geo/lugar.ts';
import { TEMA_OK, continuar, entender, esAstro, fechaLocal, type Entendido, norm } from '../src/asistente/entender.ts';
import { actividad, cotidiano, esActividad } from '../src/asistente/cotidiano.ts';
import { comparar, contestar, entendi, nombreDia, usaAhora } from '../src/asistente/experto.ts';
import { definiciones, explicar } from '../src/asistente/glosario.ts';
import { calcular } from '../src/inicio/astro.ts';
import { PREGUNTA_MAX, type Contexto, type NubiPedido, type Respuesta } from '../shared/nubi.ts';
import { archivoDatos, type TextFile as TF } from './github-file.ts';
import { Respaldo } from './providers/smn/respaldo.ts';
import type { TextFile } from './github-file.ts';

export interface ApiOptions {
  fetcher?: Fetcher;
  /** Lluvia estimada por satélite; `dir`: dónde guarda la historia. Para pruebas, `rain`. */
  lluvia?: { dir?: string; rain?: SatRain };
  /** Dónde guardar las últimas 24 h de nubes, tormentas y rayos (null: no se guardan). */
  historia?: string | null;
  /** Rayos (GOES-19 GLM); por defecto, el bucket público de NOAA. */
  glmUpstream?: GlmUpstream;
  /** Para pruebas: imágenes del satélite sin red. */
  abi?: GoesSat;
  dsi?: SatDsi;
  /** Perfil de temperatura del GFS (tropopausa y tipo de precipitación); por defecto, el bucket público de NOAA. */
  gfsUpstream?: GfsUpstream;
  /** true: sondeo continuo (proceso persistente). false: actualización a pedido (serverless). */
  polling: boolean;
  /** Modo a pedido: cuánto esperar como mucho a los feeds antes de responder con lo que haya. */
  waitBudgetMs?: number;
  /** PRIV: clave de acceso (sin ella queda apagado) y dónde se guarda lo cargado. Por defecto, variables de entorno. */
  editor?: { clave?: string; store?: EditorStore };
  /** Dónde se guardan los comentarios (por defecto, comentarios/lista.json en datos-priv o en data/). */
  comentarios?: TF;
  /** Dónde se guardan las cantidades de visitas. */
  estadisticas?: TF;
  /** Mide la máquina (server/medidor.ts). Sin esto, PRIV no muestra el servidor. */
  medidor?: Medidor;
  /** Preguntas libres a Nubi; por defecto, variables de entorno. null: apagadas. */
  ia?: { cfg: IaConfig; fetch?: typeof fetch } | null;
  /** Con qué se busca en Wikipedia; sin esto, la búsqueda está apagada. */
  enciclopedia?: typeof fetch;
  /** Cuentas, gente en el mapa y chat. Sin esto, no existe. */
  comunidad?: OpcionesComunidad | null;
  /** Con qué se consulta a NASA y AEMET para Nubi; sin esto, no se les pide nada. */
  fuentes?: typeof fetch;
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
  /** Carta sinóptica: frentes, presión y chorro. */
  sinoptica?: Sinoptica | null;
  /** Vientos medidos por el satélite. */
  vientos?: VientosSat | null;
  /** Notificaciones al celu: dónde guardar las suscripciones (cifradas). Sin esto, apagadas. */
  push?: { file: TextFile; secret?: string; url: string; selfUrl?: string } | null;
}

export interface Api {
  /** Responde un pedido de /api/*; null si la ruta no es de la API. */
  handle(req: Request): Promise<Response | null>;
}

const SAT_TILE_RE = /^\/api\/satelite\/teselas\/(foto|ir|wv|cape)\/(\d{11})\/(\d{1,2})\/(\d{1,5})\/(\d{1,5})\.png$/;
const RAIN_TILE_RE = /^\/api\/lluvia\/teselas\/([a-z]+\d*)\/(\d{12})\/(\d{1,2})\/(\d{1,5})\/(\d{1,5})\.png$/;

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

const CUANDO_CIELO = /\b(proxim[oa]s?|cuando|se (ven?|puede)|puedo ver|mirar|observar|esta noche|hoy|este mes|eventos?)\b/;
const EVENTO_CIELO = /\b(eclipse|meteoros?|meteoritos?|estrellas? fuga|lluvias? de estrellas|cometa|superluna|solsticio|equinoccio|aurora|jupiter|saturno|marte|venus|geminidas|perseidas|planetas?)/;
export function createApi(opts: ApiOptions): Api {
  const fetcher = opts.fetcher ?? httpFetcher;
  const respaldo = opts.respaldo ? new Respaldo(opts.respaldo) : null;
  const feeds = SMN_FEEDS.map((c) => new SmnFeed(c, fetcher, c.kind === 'alerta' ? respaldo : null));
  const histAvisos = opts.polling && opts.historia ? new HistoriaAvisos(join(opts.historia, 'avisos.gz')) : null;
  const vecinos = opts.vecinos && opts.polling ? VECINOS.map((c) => new VecinoFeed(c, opts.vecinos!)) : [];
  const glm = new GlmFeed(opts.glmUpstream);
  const sat = opts.abi ?? new GoesSat();
  const gfs = new GfsIsotherms(opts.gfsUpstream);
  const histSat = opts.polling && opts.historia ? new HistoriaSat(join(opts.historia, 'nubes')) : null;
  sat.hist = histSat;
  if (opts.polling && opts.historia) {
    glm.hist = new HistoriaRayos(join(opts.historia, 'rayos'));
    glm.histLargos = new HistoriaLargos(join(opts.historia, 'rayos'));
  }
  // Lluvia estimada, con las nubes y los rayos de arriba. Sin proceso persistente alcanza con las últimas 3 h.
  const rain = opts.lluvia?.rain ?? new SatRain({
    imagenes: () => sat.guardadas(), ir: (id) => sat.irFrame(id)?.ir ?? null, rayos: (a, b) => glm.flashesBetween(a, b),
    bulbo: (t) => opts.modelos?.bulbo(t) ?? null,
    perfil: (t) => { void gfs.get(); const g = gfs.current(); return g && Math.abs(Date.parse(g.valid) - t) <= 4 * 3600_000 ? g : null; },
    dir: opts.lluvia?.dir, hours: opts.polling ? 24 : 3, pluvios: () => estaciones?.pluvios() ?? [],
  });
  if (opts.polling) rain.start();
  if (opts.polling && opts.historia) limpiarSiempre([join(opts.historia, 'nubes'), join(opts.historia, 'rayos'), ...(opts.lluvia?.dir ? [opts.lluvia.dir] : [])]);
  /** Tipo de precipitación (lluvia, nieve…) según el perfil de temperatura del GFS. */
  const tipoEn = (lon: number, lat: number) => {
    const g = gfs.current(), a = g ? ptypeAt(g, lon, lat) : null;
    return a ? ptypeOf(a) : null;
  };
  /** Lo que dice el satélite, llevado a lo que midieron las estaciones de la zona (si exagera, no se avisa «fuerte»). */
  const ajustada = (mmh: number, lon: number, lat: number) => mmh * Math.min(1, rain.factor(lon, lat) ?? 1);
  /** Lluvia más fuerte adentro de una nube (mm/h, ajustada). El centro y el radio salen de su contorno. */
  const lluviaEn = (hull: [number, number][], cx: number, cy: number): number | null => {
    if (!hull.length) return null;
    const km = Math.min(150, Math.max(...hull.map(([x, y]) => distKm(cx, cy, x, y))));
    const f = rain.strongest(cx, cy, km, Date.now(), (x, y) => distToHull(x, y, hull, cx, cy) === 0);
    return f && ajustada(f.mmh, f.lon, f.lat);
  };
  // Tormentas fuertes: topes que sobresalen (tropopausa del GFS) y rayos del GLM.
  const movs = new Movimientos(sat);
  const satTops = new SatTops(sat, () => gfs.current(), glm);
  // Inestabilidad (CAPE, LI) del GOES-19: se baja solo mientras alguien la mira.
  const satDsi = opts.dsi ?? new SatDsi(opts.glmUpstream ?? httpGlm(), abiProcess().dsi);
  /** Fotos de las notificaciones ya hechas. */
  /** Lo que se junta con cada tormenta (server/evidencia.ts), una vez por minuto. */
  let ctx: { min: number; c: Evidencias } | null = null;
  const contextoAhora = (): Evidencias => {
    const now = Date.now(), min = Math.floor(now / 60_000);
    if (ctx?.min !== min)
      ctx = { min, c: {
        estaciones: estaciones ? preparar(estaciones.oficiales(now), (id, d) => estaciones!.temperaturas(id, d), (lon, lat, t) => opts.modelos?.superficie(lon, lat, t) ?? null) : [],
        avisos: snap ? lastFeatures : [],
        sondeos: sondeos?.response(now) ?? null,
        frentes: cartaDe(opts.sinoptica?.ver(now, null)?.horas ?? [], now)?.frentes ?? [],
      } };
    return ctx.c;
  };
  const peligros = crearPeligros({ frio: (lon, lat, t) => { const m = opts.modelos?.superficie(lon, lat, t); return !!m && bulboHumedo(m.temp, m.hum) <= TW_FRIO; }, modelos: () => opts.modelos ?? null, gfs: () => gfs.current(), topes: satTops, cuadros: () => sat.frames().frames, contexto: contextoAhora, lluvia: (lon, lat, t) => rain.nucleo(lon, lat, t) });
  const potenciales = new Potenciales(() => opts.sinoptica ?? null);
  const riesgo = crearRiesgo(() => opts.modelos ?? null, potenciales);
  const histRiesgo = opts.historia ? new RiesgoHistoria(join(opts.historia, 'riesgo')) : null;
  const satStorms = new SatStorms(sat, {
    peligros: (s, k, t, r) => peligros.de(s, k, t, r),
    shear: (lon, lat) => peligros.shearEn(lon, lat),
    viento: vientoDeMapas(() => opts.sinoptica?.mapas ?? null),
    tops: (id) => satTops.get(id),
    flashesBetween: (a, b) => glm.flashesBetween(a, b),
    longFlashes: () => (glm.latest() ? glm.longFlashes(30) : null),
    dsi: (lon, lat) => satDsi.value(lon, lat),
  }, opts.polling ? Math.floor(Date.now() / 1000) - 1_790_000_000 : 1);
  /** Junta la historia: nubes y rayos cada minuto, y las tormentas de cada imagen cuando ya están todos sus rayos. */
  async function juntarHistoria() {
    try {
      await Promise.all([sat.refresh(), glm.refresh(Date.now(), 30), gfs.get()]);
      await glm.archivar();
      for (const f of histSat && gfs.current() ? sat.frames().frames : []) {
        const t = Date.parse(f.time), edad = Date.now() - t;
        if (edad < 20 * 60_000 || edad > 45 * 60_000 || histSat!.tieneCalculo(f.id)) continue;
        const tormentas = satStorms.get(f.id);
        if (tormentas.flashesFrom) await histSat!.guardarCalculo(f.id, t, { tormentas, topes: satTops.get(f.id), traza: peligros.traza(f.id) });
      }
      void sat.completarDia();
    } catch {
      /* se prueba de nuevo en un minuto */
    }
    setTimeout(juntarHistoria, 60_000).unref();
  }
  if (histSat) void juntarHistoria();
  /** Lo calculado en su momento, para una imagen que ya no es de las últimas (undefined: es reciente, se calcula ahora). */
  const calculado = (id: string | null) => {
    if (!id || !histSat || !histSat.tiene(id) || Date.now() - histSat.hora(id)! < 45 * 60_000) return undefined;
    return histSat.calculo(id) ?? (sat.frames().frames.some((f) => f.id === id) ? undefined : null);
  };
  const seguidor = new Seguidor(
    () => (histSat ? histSat.imagenes() : sat.frames().frames.map((f): [string, number] => [f.id, Date.parse(f.time)])),
    (id) => { const v = calculado(id); return v === undefined ? satStorms.get(id) : (v?.tormentas ?? null); },
  );
  const lector = opts.dsi ? null : abiProcess(), satNubes = lector && new SatNubes(opts.glmUpstream ?? httpGlm(), lector);
  const relieves = new Relieve({
    nubes: () => satNubes?.actual() ?? null,
    imagenes: () => sat.guardadas(), ir: (id) => sat.irFrame(id)?.ir ?? null, nucleos: (id, t) => seguidor.nucleos(id, t),
    perfil: (lon, lat) => { const g = gfs.current(); return g ? nivelesAt(g, lon, lat) : null; }, rayos: (a, b) => glm.flashesBetween(a, b),
    lluvia: (t) => rain.mapa(t), formas: (a, b) => glm.formas(a, b),
  });
  const SIN_HISTORIA = 'de esa hora no quedaron guardados los rayos';
  const waitBudgetMs = opts.waitBudgetMs ?? 7000;

  let snap: { json: string; etag: string } | null = null;
  const estadisticas = createEstadisticas({ file: opts.estadisticas ?? archivoDatos('estadisticas/dias.json') });
  const comentarios = createComentarios({
    file: opts.comentarios ?? archivoDatos('comentarios/lista.txt', true),
    secret: process.env.NUBENTO_PUSH_SECRETO || process.env.NUBENTO_PRIV_CLAVE || process.env.NUBENTO_GH_TOKEN || 'nubento-local',
  });
  const nubi = opts.ia === undefined ? createAsistente(iaDelEntorno()) : createAsistente(opts.ia?.cfg ?? null, { fetch: opts.ia?.fetch });
  const enciclopedia = createEnciclopedia(opts.enciclopedia ?? null);
  const fuentes = createFuentes(opts.fuentes ?? null);
  const comunidad = opts.comunidad ? createComunidad(opts.comunidad) : null;
  const editor = createEditor({
    // NUBENTO_EDITOR_CLAVE: el nombre que tuvo un rato (17/12/2026).
    clave: opts.editor ? opts.editor.clave : (process.env.NUBENTO_PRIV_CLAVE ?? process.env.NUBENTO_EDITOR_CLAVE),
    store: opts.editor?.store ?? storeFromEnv(),
    extra: async (req, path) => {
      if (path === '/api/priv/comunidad') return comunidad ? comunidad.priv(req) : json({ prendida: false, social: false, cuentas: 0, conectados: 0, limitadas: [], denuncias: [] }, 200);
      if (path === '/api/priv/resumen' && req.method === 'GET') return json(await resumenPriv(req), 200, { 'cache-control': 'no-store' });
      if (path === '/api/priv/estadisticas' && req.method === 'GET') return json(await estadisticas.ver(), 200, { 'cache-control': 'no-store' });
      if (path !== '/api/priv/comentarios') return null;
      if (req.method === 'GET') return json({ comentarios: await comentarios.listar() }, 200, { 'cache-control': 'no-store' });
      if (req.method === 'DELETE') return json({ ok: await comentarios.borrar(new URL(req.url).searchParams.get('id') ?? '') }, 200, { 'cache-control': 'no-store' });
      return json({ error: 'método' }, 405);
    },
    onChange: () => {
      rebuild();
      void histAvisos?.anotar('manual', editor.features(), true);
    },
    historial: () => respaldo?.historial ?? [],
  });

  /** Con la sesión de PRIV, acceso total. Las rutas de una función paga tienen que preguntar acá. */
  const nivelDe = (req: Request): Nivel => (editor.conSesion(req) ? 'total' : 'todos');
  const desde = new Date().toISOString();
  async function resumenPriv(req: Request): Promise<ResumenPriv> {
    const lista = await comentarios.listar();
    const com = comunidad ? ((await (await comunidad.priv(new Request(req.url))).json()) as { prendida: boolean; social: boolean; denuncias: unknown[]; cuentas: number; correos: { usados: number; tope: number } }) : null;
    const f = (grupo: string) => (s: { label: string; ok: boolean; lastSuccess: string | null; error: string | null; items: number }): FuentePriv => ({ nombre: s.label, grupo, ok: s.ok, ultima: s.lastSuccess, error: s.error, items: s.items });
    return {
      nivel: nivelDe(req), pagas: Object.values(PAGAS), desde,
      servidor: (await opts.medidor?.ver().catch(() => null)) ?? null, cupos: { ia: nubi.uso(), correos: com?.prendida ? com.correos : null }, avisosMandados: push?.mandadas ?? 0,
      avisos: push?.count ?? null,
      comentarios: { total: lista.length, ultimo: lista[0]?.t ?? null },
      comunidad: { prendida: com?.prendida ?? false, social: com?.social ?? false, denuncias: com?.denuncias.length ?? 0, cuentas: com?.cuentas ?? 0 },
      fuentes: [
        ...feeds.map((x) => f('Avisos de Argentina')(x.status)), ...vecinos.map((x) => f('Avisos de países vecinos')(x.status)),
        ...[sat.status, rain.status, glm.status].map(f('Satélite')),
        ...Object.values(estaciones?.fuentes ?? {}).map(f('Estaciones')), ...Object.values(rios?.fuentes ?? {}).map(f('Ríos')),
      ],
    };
  }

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
  const clima = rios && new Clima(bajarClima, () => rios.nino.pacifico(), archivoDatos('clima/mjo.json'));
  if (clima) clima.start();
  const mapasClima = clima && new MapasDelClima(bajarMapa, archivoDatos('clima/mapas.json'));
  if (mapasClima) mapasClima.start();
  const historiaClima = clima && new HistoriaClima(bajarParte, archivoDatos('clima/historia.bin'), () => rios.nino.roni());
  historiaClima?.start();
  const campo = mapasClima && new Campo(httpNet(), archivoDatos('campo/estado.bin'), trabajoAparte, () => mapasClima.response(), () => historiaClima?.lluviaAnual() ?? null);
  campo?.start();
  const incendios = campo && new Incendios(httpGlm(), abiProcess().fuegos, archivoDatos('incendios/estado.json'), dondeQueda, (lon, lat) => campo.humoDesde(lon, lat));
  incendios?.start();
  const sondeos = opts.sondeos && opts.polling ? new Sondeos(opts.sondeos.bajar, opts.sondeos.archivo) : null;
  void sondeos?.start();
  const estaciones = opts.estaciones && opts.polling ? new Estaciones(opts.estaciones.bajar, opts.estaciones.dir ?? null, (lon, lat, t) => opts.modelos?.superficie(lon, lat, t)?.temp ?? null) : null;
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
    if (url.pathname === '/api/estaciones/una') {
      const e = estaciones.buscar(url.searchParams.get('id') ?? '');
      return e ? json(e, 200, { 'cache-control': 'public, max-age=60' }) : json({ error: 'No está esa estación' }, 404);
    }
    if (url.pathname === '/api/estaciones/tops') {
      const p = PERIODOS_TOP.find((x) => x === url.searchParams.get('p'));
      if (!p) return json({ error: 'No hay ese período' }, 404);
      try {
        const r = await estaciones.tops(p);
        return r ? json(r, 200, { 'cache-control': 'public, max-age=300' }) : json({ error: 'cargando' }, 503, { 'retry-after': '5', 'cache-control': 'no-store' });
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
        const c = await rios.curva(url.searchParams.get('id') ?? '', DIAS_CURVA.find((d) => String(d) === url.searchParams.get('dias')) ?? 10);
        return c ? json(c, 200, { 'cache-control': 'public, max-age=300' }) : json({ error: 'Esa estación no tiene curva' }, 404);
      } catch (e) {
        return json({ error: (e as Error).message }, 502, { 'cache-control': 'no-store' });
      }
    }
    if (url.pathname === '/api/rios/nino') return json(await rios.nino.response(), 200, { 'cache-control': 'public, max-age=600' });
    if (url.pathname !== '/api/rios') return json({ error: 'no existe' }, 404);
    if (!riosSnap || Date.now() - riosSnap.at > 60_000) {
      const r = rios.response((estaciones?.response()?.estaciones ?? []).flatMap((e) => (e.r?.mm72 ? [{ lon: e.lon, lat: e.lat, mm: e.r.mm72[0] }] : [])));
      if (!r) return json({ error: 'cargando' }, 503, { 'retry-after': '10', 'cache-control': 'no-store' });
      const s = JSON.stringify(r);
      riosSnap = { at: Date.now(), json: s, etag: '"r' + createHash('sha1').update(s).digest('base64url').slice(0, 20) + '"' };
    }
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60', etag: riosSnap.etag };
    if (req.headers.get('if-none-match') === riosSnap.etag) return new Response(null, { status: 304, headers });
    return new Response(riosSnap.json, { status: 200, headers });
  }

  /** Todo lo de un lugar para la pantalla de inicio, en un solo pedido. No espera a lo que tarde: llega en el próximo. */
  async function inicioRoute(url: URL): Promise<Response> {
    const n = (k: string) => (url.searchParams.get(k) ? Math.round(Number(url.searchParams.get(k)) * 100) / 100 : NaN);
    const [lat, lon] = [n('lat'), n('lon')];
    if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return json({ error: 'lat/lon inválidos' }, 400);
    return json(await inicioDe(lat, lon, Date.now()), 200, { 'cache-control': 'public, max-age=45' });
  }

  /** Dónde está una tormenta fuera de Argentina: la estación oficial más cercana. */
  function lugarTormenta(lon: number, lat: number, es: EstacionMeteo[]): string | null {
    let e: EstacionMeteo | null = null, km = 90;
    for (const x of es) {
      const d = Math.hypot((x.lon - lon) * 111.32 * Math.cos((lat * Math.PI) / 180), (x.lat - lat) * 111.32);
      if (d < km) (km = d), (e = x);
    }
    return e && `Cerca de ${e.nombre}`;
  }

  async function inicioDe(lat: number, lon: number, now: number): Promise<InicioResponse> {
    const espera = <T>(p: Promise<T>, ms: number) => Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
    const nuevo = Promise.all([sat.refresh(), gfs.get(), glm.refresh(now, 30)]).catch(() => null);
    // Si los rayos y la imagen que ya hay son de hace muy poco, se contesta con eso; lo nuevo queda para el próximo pedido.
    const img = satStorms.get(null).time;
    const fresco = now - glm.latest() < 150_000 && glm.near(lon, lat).complete && !!img && now - Date.parse(img) < 20 * 60_000;
    if (!fresco) await espera(nuevo, Math.min(waitBudgetMs, 4000));
    const st = satStorms.get(null), nu = nucleosAhora(now);
    // Pesan más y tardan: quedan para el próximo pedido.
    void satNubes?.refresh(now);
    const [a, b] = sat.guardadas().slice(-2), m = a && b && b.t - a.t <= MOV_MAX_MS ? movs.ver(a.t, b.t) : null, rr = rain.at(now);
    const hasta = glm.latest();
    const fl = hasta ? glm.flashesBetween(hasta - 30 * 60_000, hasta) : null;
    const ray = rayosDe(fl ?? [], lon, lat, hasta);
    const oficiales = estaciones?.oficiales(now) ?? [];
    return {
      ia: nubi.activo(),
      generado: new Date(now).toISOString(),
      ...estacionesDe(oficiales, lon, lat, now),
      modelo: modelos?.superficie(lon, lat, now) ?? null,
      cielo: cieloDe(satNubes?.actual(now) ?? null, nu?.ns ?? [], lon, lat, m && velocidad(m, b.t - a.t, lon, lat), rr ? rain.value(rr, lon, lat) : null, now),
      tormentas: st.time ? { hora: st.time, lista: tormentasDe(st.storms, lon, lat, (s) => lluviaEn(s.hull, s.cx, s.cy), nu?.ns) } : null,
      vivo: nu && vivoEn(nu.ns, lon, lat),
      rayos: hasta ? glm.near(lon, lat) : null,
      severas: st.time && now - Date.parse(st.time) < 45 * 60_000 ? { hora: st.time, ...severasDe(st.storms, lon, lat, (x, y) => lugarTormenta(x, y, oficiales)) } : null,
      sondeo: sondeos ? sondeoDe(sondeos.response(now), lon, lat, now) : null,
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
   * Pregunta escrita a Nubi, de lo que no gasta nada a lo que sí: reglas propias con nuestros datos, glosario, organismos
   * de ciencia (server/fuentes.ts), Wikipedia y, si está prendida, la IA. La ubicación se redondea a ~1 km y no sale de este servidor.
   */
  /** Lo que manda la página de la pregunta anterior: se revisa, no se confía. */
  const contexto = (c: unknown): Contexto | undefined => {
    const x = c as Partial<Contexto> | null | undefined;
    if (!x || !Array.isArray(x.temas) || !Array.isArray(x.fechas)) return undefined;
    const l = x.lugar;
    const bien = l && typeof l.nombre === 'string' && l.nombre.length < 80 && Math.abs(l.lat) <= 90 && Math.abs(l.lon) <= 180;
    return { temas: x.temas.filter((t) => TEMA_OK.has(t)).slice(0, 3), fechas: x.fechas.filter((f) => typeof f === 'string' && /^20\d\d-\d\d-\d\d$/.test(f)).slice(0, 7), lugar: bien ? { nombre: l.nombre, lat: l.lat, lon: l.lon } : null, act: esActividad(x.act) ? x.act : undefined };
  };

  /** La parte activa de las tormentas de ahora. null: la imagen o los rayos no son recientes. */
  let nucleosHechos: { k: string; ns: Nucleo[]; hora: number; json?: string } | null = null;
  function nucleosAhora(now: number) {
    const st = satStorms.get(null), hora = st.time ? Date.parse(st.time) : 0, hasta = glm.latest();
    if (!hora || now - hora > 45 * 60_000 || !hasta || now - hasta > 10 * 60_000) return null;
    const k = `${st.time}|${Math.floor(hasta / 60_000)}|${modelos?.version() ?? ''}`;
    if (nucleosHechos?.k === k) return nucleosHechos;
    const cs = satStorms.celdas.en(hasta);
    return cs ? (nucleosHechos = { k, hora: hasta, ns: nucleosDe(st.storms, cs, (s, r) => peligros.de(s, s.minC + 273.15, hasta, r)) }) : null;
  }

  /** «¿Qué tormenta cazo?»: cuál conviene mirar y desde dónde (server/caza.ts). */
  async function caza(y: Entendido, p: { lat: number; lon: number }, now: number): Promise<Respuesta> {
    const x: Entendido = { ...y, temas: ['potencial'] };
    const dia = x.fechas[0] && x.fechas[0] !== fechaLocal(now) ? x.fechas[0] : null;
    if (!dia) await inicioDe(p.lat, p.lon, now);
    const st = satStorms.get(null), hora = st.time ? Date.parse(st.time) : 0, hasta = glm.latest();
    const rayos = hasta && now - hasta < 10 * 60_000 ? glm.flashesBetween(hasta - 30 * 60_000, hasta) : null;
    const d: DatosCaza = {
      now, p, celdas: { hora: hasta, lista: rayos && !dia ? (satStorms.celdas.en(hasta) ?? []) : [] }, avisos: snap ? lastFeatures : null,
      sat: hora && now - hora < 40 * 60_000 ? { hora, lista: st.storms } : null,
      rayos,
      modelos: modelos ? (lon, lat) => modelos.point(lon, lat, now, 8) : null,
      lluviaEn, pueblos: cercaDe, dia: (lon, lat, t) => cosZenith(lat, lon, t) > 0.05,
    };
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
      now, p, inicio: await inicioDe(p.lat, p.lon, now), avisos: snap ? lastFeatures : null, modelos: pm, tormentas: satStorms.get(null), dia: cosZenith(p.lat, p.lon, now) > 0,
    });

    // Un sondeo: el que se está mirando o, si lo nombra, el del observatorio más cercano.
    const perfilDe = (id: string, t: string) => sondeos?.perfil(id, t) ?? null, sd = (b?.antes as Partial<Contexto> | undefined)?.sondeo;
    const mirando = sd && typeof sd.id === 'string' && typeof sd.t === 'string' && !x0.lugar ? perfilDe(sd.id, sd.t) : null;
    const sobreSondeo = (n: string) => (mirando ? contestarSondeo(n, mirando, anterior(sondeos!.response(now), mirando, perfilDe), now) : null);
    if (sondeos && !x0.concepto && !x0.ajena && !x0.sinLugar) {
      if (mirando && esDelSondeo(x0.n)) return ok(sobreSondeo(x0.n)!);
      if (/\b(radio)?sondeos?\b|\bskew\b|globos? meteorologic/.test(x0.n)) return ok({ ...sondeoCerca(sondeos.response(now), p, now, perfilDe, x0.n), entendi: x.lugar ? `Sondeo · ${x.lugar.nombre}` : 'Sondeo' });
    }
    if (x.concepto) {
      const ts = x.ajena ? [] : definiciones(pregunta);
      if (ts.length) {
        const r: Respuesta = explicar(ts, mirando ? [] : pm?.models.flatMap((m) => m.days.filter((d) => d.date === fechaLocal(now))) ?? []);
        r.links = juntar(r.links ?? [], lecturas(pregunta));
        // «¿Qué es el CAPE?» mirando un sondeo: qué es, y cuánto hay ahí.
        const s = mirando && esDelSondeo(x0.n) ? sobreSondeo(x0.n) : null;
        if (s && !/^(No|Eso)/.test(s.titulo)) Object.assign(r, { puntos: [...(r.puntos ?? []), `En el sondeo de ${mirando!.estacion.nombre}: ${s.titulo}. ${s.texto}`], sondeo: s.sondeo, seguir: s.seguir });
        // Sin otro link, el de Wikipedia para leer más, si es justo ese tema y no hace esperar.
        if (!r.links!.length && ts.length === 1) {
          const w = await Promise.race([enciclopedia(ts[0].t), new Promise<null>((k) => setTimeout(k, 1500, null).unref())]);
          if (w && norm(w.titulo).startsWith(norm(ts[0].t))) r.links = [{ texto: `Leer más: ${w.titulo} en Wikipedia`, url: w.url }];
        }
        return ok(r);
      }
    } else if (act || (x.temas.length && !(x.dudosa && nubi.activo()))) {
      const astro = x.temas[0] === 'sol' || x.temas[0] === 'luna' ? calcular(p.lat, p.lon, now) : null;
      if (x.temas[0] === 'potencial' && !x.sinLugar && !x.pasado) return ok(await caza(x, p, now));
      // Lo de mañana en adelante no necesita el satélite ni los rayos: se contesta sin esperarlos.
      const de = async (q: { lat: number; lon: number }) => ({
        now, p: q, inicio: (act ? !x.fechas.length || x.ahora || x.fechas.includes(fechaLocal(now)) : usaAhora(x, now)) ? await inicioDe(q.lat, q.lon, now) : null, avisos: snap ? lastFeatures : null, modelos: modelos ? modelos.point(q.lon, q.lat, now, 8) : null,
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
      if (ts.length && !x.dudosa) {
        const r = explicar(ts, []);
        return ok({ ...r, links: juntar(r.links, lecturas(pregunta)) });
      }
    }

    const astro = esAstro(x.n);
    // «¿Qué se ve en el cielo?», «¿cuándo es la próxima lluvia de meteoros?»: la guía del mes de NASA.
    const cuando = astro && !/\b(que (es|son|significa)|como se|por ?que|cuant[oa]s?)\b/.test(x.n) && (x.cual || CUANDO_CIELO.test(x.n));
    const [f, w, mes] = await Promise.all([fuentes.explicar(pregunta), enciclopedia(pregunta), cuando ? fuentes.cielo(fechaLocal(now)) : null]);
    if (mes) {
      const e0 = EVENTO_CIELO.exec(x.n)?.[0], evento = e0 && new RegExp(/estrella/.test(e0) ? '\\bmeteor' : /planeta/.test(e0) ? '\\b(mercurio|venus|marte|jupiter|saturno)\\b.*(brill|visible|se ve|conjuncion|alinea|oposicion|cerca de la luna|junto a)' : e0.length > 6 ? `\\b${e0.slice(0, 6)}` : `\\b${e0}\\b`);
      const ev = mes.eventos.filter((e) => !evento || evento.test(norm(e)));
      if (ev.length) return ok({
        titulo: 'Qué mirar en el cielo este mes', puntos: ev, links: juntar([mes.link], lecturas(pregunta)),
        fuente: 'De la guía mensual de NASA, que es para todo el mundo: desde acá algo puede verse distinto o no verse. Si hay nubes, tampoco se ve.', seguir: ['¿Va a estar nublado esta noche?', '¿Qué es una lluvia de meteoros?'],
      });
    }
    // Primero el organismo de ciencia; Wikipedia, si no lo tiene.
    const corta = f && f.texto.length < 140 && w;
    const h = (!corta && f) || (w && { titulo: w.titulo, texto: w.texto, org: 'Wikipedia', link: { texto: `${w.titulo} en Wikipedia`, url: w.url } });
    const link = juntar([...(h ? [h.link] : []), ...(mes ? [mes.link] : []), ...(f ? [f.link] : []), ...(w ? [{ texto: `${w.titulo} en Wikipedia`, url: w.url }] : [])], x.concepto || astro ? lecturas(pregunta) : []);
    const deQuien = h === f && f ? `De ${f.org}.` : 'De Wikipedia, con licencia CC BY-SA 4.0. No es una fuente oficial.';
    // Un artículo no sabe qué se ve esta noche ni cuándo es el próximo: que no parezca que lo contesta.
    const fecha = astro && (x.cual || /\b(proxim[oa]s?|se ven?|esta noche|hoy)\b/.test(x.n)) ? ['La fecha o el horario de eso no lo tengo: esto es información general.'] : undefined;
    if (h && (x.concepto || astro)) return ok({ titulo: h.titulo, texto: h.texto, puntos: fecha, fuente: deQuien, links: link });
    let porque = '';
    if (nubi.activo()) {
      const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'x';
      const r = await nubi.preguntar(pregunta, `${p.lat},${p.lon}${mirando ? `|${sd!.id}|${sd!.t}` : ''}`, ip, async () => `${datosPara(await entrada())}${mirando ? `\n${datosSondeo(mirando, now)}` : ''}${h ? `\nENCICLOPEDIA (${h.org}, «${h.titulo}»): ${h.texto}` : ''}`);
      if ('texto' in r.body)
        return ok({
          titulo: 'Nubi dice', texto: r.body.texto, links: link,
          fuente: `Redactado por una IA con los datos de Nubento${h ? ` y de ${h.org}` : ''}: puede equivocarse. Ante una alerta, valen los avisos oficiales.${r.body.ajenos ? ' Ojo: hay valores que no salen de nuestros datos; tomalos como información general.' : ''}`,
        });
      porque = r.body.error;
    }
    if (h) return ok({ titulo: h.titulo, texto: h.texto, fuente: `Es lo más parecido que encontré. ${deQuien}`, links: link });
    if (link.length) return ok({ titulo: 'Eso no lo tengo resumido', texto: 'Pero lo explican bien en estas páginas:', fuente: 'Páginas elegidas de organismos de ciencia.', links: link });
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
        lluvia: (lon, lat) => {
          const f = rain.strongest(lon, lat, LLEGA_KM);
          return f && { ...f, ajustada: ajustada(f.mmh, f.lon, f.lat) };
        },
        lluviaEn: (s) => lluviaEn(s.hull, s.cx, s.cy),
        vivo: (s, lon, lat) => { const n = nucleosAhora(Date.now()); return n ? vivoEn(n.ns, lon, lat, s.id) : undefined; },
        rios: () => rios?.estaciones() ?? [],
        estaciones: () => estaciones?.oficiales() ?? [],
        orilla: (lon, lat) => orilla.km(lon, lat),
        modelos: opts.modelos ? (lon, lat) => opts.modelos!.point(lon, lat) : undefined,
        log: (m) => console.log(m),
      })
    : null;
  if (push && opts.polling) push.start(opts.push?.selfUrl);
  if (opts.polling) void opts.sinoptica?.start();
  if (opts.polling) void opts.vientos?.start();
  let sinSnap: { at: number; json: string } | null = null;
  async function sinopticaRoute(url: URL): Promise<Response> {
    const sin = opts.sinoptica;
    if (!sin) return json({ error: 'La carta no está disponible en este servidor' }, 404);
    if (url.pathname === '/api/sinoptica/lineas') {
      const l = sin.lineas(Number(url.searchParams.get('t')));
      return l ? json(l, 200, { 'cache-control': 'public, max-age=3600' }) : json({ error: 'No hay carta de esa hora' }, 404, { 'cache-control': 'no-store' });
    }
    const t = Number(url.searchParams.get('t'));
    if (url.pathname === '/api/sinoptica/mapa') {
      const q = url.searchParams.get('q') ?? '', c = Object.hasOwn(CAMPOS, q) ? CAMPOS[q as CampoId] : null;
      const b = c && sin.mapas ? await sin.mapas.leer(t, c.partes) : null;
      // La dirección lleva la corrida: con una nueva es otra, y esta no cambia más.
      return b
        ? new Response(b as BodyInit, { headers: { 'content-type': 'application/octet-stream', 'content-encoding': 'gzip', 'cache-control': 'public, max-age=43200' } })
        : json({ error: 'No hay mapa de esa hora' }, 404, { 'cache-control': 'no-store' });
    }
    if (url.pathname === '/api/sinoptica/vientos') {
      const v = opts.vientos?.ver(Number.isFinite(t) ? t : Date.now()) ?? { t: null, v: [] };
      // Los canales de una hora van saliendo de a uno: lo reciente se vuelve a preguntar.
      return json(v, 200, { 'cache-control': `public, max-age=${v.t !== null && Date.now() - v.t > 3 * 3600_000 ? 3600 : 240}` });
    }
    if (url.pathname !== '/api/sinoptica') return json({ error: 'no existe' }, 404);
    if (!sinSnap || Date.now() - sinSnap.at > 60_000) {
      const id = sat.newest(), r = sin.ver(Date.now(), id ? (lon, lat) => sat.value(id, lon, lat) : null);
      if (!r) return json({ error: 'La carta se está armando' }, 503, { 'retry-after': '60', 'cache-control': 'no-store' });
      sinSnap = { at: Date.now(), json: JSON.stringify(r) };
    }
    return new Response(sinSnap.json, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' } });
  }
  const modelos = opts.modelos ?? null;
  if (modelos && opts.polling) {
    modelos.start();
    // El mapa de riesgo se arma apenas entra una corrida o cambia el día, no cuando alguien lo abre.
    let armado = '';
    setInterval(() => {
      const v = `${modelos.version()}|${potenciales.version()}`;
      if (v === armado || !modelos.fechas().length) return;
      armado = v;
      void (async () => {
        const hoy = await riesgo(0);
        // Con un modelo solo todavía no es el mapa del día: se guarda cuando están al menos dos.
        if (hoy && modelos.dia(modelos.fechas()[0]).modelos.length > 1) await histRiesgo?.guardar(hoy.json).catch(() => {});
        for (const d of [1, 2]) await riesgo(d);
        await histRiesgo?.limpiar();
      })().catch(() => (armado = ''));
    }, 30_000).unref();
    if (histRiesgo) setInterval(() => { const n = nucleosAhora(Date.now()); if (n) void histRiesgo.ver(n.ns, n.hora).catch(() => {}); }, 60_000).unref();
  }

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
        if (f.status.ok) void histAvisos?.anotar(f.cfg.id, f.features, !f.status.error);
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
      if (v.status.ok) void histAvisos?.anotar(v.cfg.id, v.todos(), !v.status.error);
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

  /** Los avisos de las últimas 24 h que ya no están, para mirar para atrás en el mapa. */
  async function avisosHistoria(req: Request): Promise<Response> {
    if (!histAvisos) return json({ desde: 0, cerrados: [], vivos: {} }, 200, { 'cache-control': 'public, max-age=300' });
    await histAvisos.lista;
    const s = JSON.stringify(histAvisos.datos()), etag = '"' + createHash('sha1').update(s).digest('base64url').slice(0, 20) + '"';
    const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60', etag };
    return req.headers.get('if-none-match') === etag ? new Response(null, { status: 304, headers }) : new Response(s, { status: 200, headers });
  }

  /** Lluvia estimada por satélite: lista de imágenes y teselas con el valor codificado. */
  async function lluviaRoute(url: URL): Promise<Response> {
    if (url.pathname === '/api/lluvia/cuadros') {
      const p = url.searchParams.get('producto') ?? 'lluvia';
      if (!isRain(p)) return json({ error: 'producto desconocido' }, 400);
      const min = Number(url.searchParams.get('min'));
      if (!opts.polling || !rain.newest()) await Promise.race([(opts.lluvia?.rain ? Promise.resolve() : Promise.all([sat.refresh(), glm.refresh(Date.now(), 30)])).then(() => rain.refresh()), new Promise((r) => setTimeout(r, Math.max(waitBudgetMs, 12_000)))]);
      const body = await rain.frames(p, (RR_HISTORY as readonly number[]).includes(min) ? min : 120);
      return json(body, 200, body.frames.length ? { 'cache-control': 'public, max-age=60', ...cdn(60, 60) } : { 'cache-control': 'no-store' });
    }
    const m = RAIN_TILE_RE.exec(url.pathname);
    if (!m || !isRain(m[1])) return new Response(null, { status: 404 });
    const [z, x, y] = m.slice(3).map(Number);
    if (z > 8 || x >= 2 ** z || y >= 2 ** z) return new Response(null, { status: 400 });
    const t = rain.tile(m[1], m[2], z, x, y, url.searchParams.has('s'), url.searchParams.has('t'));
    const cache = { 'cache-control': 'public, max-age=86400, immutable' };
    if (t.status === 204) return new Response(null, { status: 204, headers: cache });
    if (!t.body) return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
    return new Response(new Uint8Array(t.body), { status: 200, headers: { 'content-type': 'image/png', ...cache } });
  }

  function lugar(url: URL): Response {
    // Se redondea a ~1 km: alcanza para nombrar el departamento y no se guarda ni se registra.
    const q = url.searchParams;
    const lat = Math.round(Number(q.get('lat')) * 100) / 100;
    const lon = Math.round(Number(q.get('lon')) * 100) / 100;
    if (q.get('lat') === null || q.get('lon') === null || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return json({ error: 'lat/lon inválidos' }, 400);
    }
    return json({ lugar: placeAt(lon, lat) ?? vecinaDe(lon, lat), fuente: 'Límites: IGN vía Georef (datos.gob.ar). Países vecinos: GeoNames (CC BY 4.0)' }, 200, { 'cache-control': 'public, max-age=86400' });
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

  /** Los rayos de una hora ya pasada, en binario (server/providers/glm/historia.ts). */
  function rayosHora(url: URL): Response {
    const h = Number(url.searchParams.get('h')), ahora = Math.floor(Date.now() / 3_600_000);
    if (!Number.isInteger(h) || h > ahora || h < ahora - 25) return json({ error: 'hora inválida' }, 400);
    const b = glm.hist?.hora(h) ?? new Uint8Array();
    return new Response(gzipSync(b), { headers: { 'content-type': 'application/octet-stream', 'content-encoding': 'gzip', 'cache-control': `public, max-age=${h < ahora - 1 ? 3600 : 60}` } });
  }

  /** Satélite (nubes, canal 13): lista de imágenes, teselas pintadas y valor de un punto. */
  async function satelite(url: URL): Promise<Response> {
    const path = url.pathname;
    if (path === '/api/satelite/cuadros') {
      // ?vapor=1: quien pide también mira el vapor de agua (se baja solo mientras alguien lo mira).
      const vapor = url.searchParams.get('vapor') === '1';
      await Promise.race([vapor ? sat.wantVapor() : sat.refresh(), new Promise((r) => setTimeout(r, Math.max(waitBudgetMs, 12_000)))]);
      const min = Number(url.searchParams.get('min'));
      // Recién prendido: se espera a leer lo guardado, así la barra de tiempo sale entera.
      await histSat?.lista;
      const body = sat.frames((RR_HISTORY as readonly number[]).includes(min) ? min : 120);
      // De paso se pide el GFS: al tocar un punto hace falta para el tipo de precipitación.
      if (body.frames.length) void gfs.get().catch(() => undefined);
      const age = vapor ? 30 : 60;
      return json(body, body.frames.length ? 200 : 502, body.frames.length ? { 'cache-control': `public, max-age=${age}`, ...cdn(age, age) } : { 'cache-control': 'no-store' });
    }
    if (path === '/api/satelite/inestabilidad') {
      await Promise.race([satDsi.refresh(), new Promise((r) => setTimeout(r, Math.max(waitBudgetMs, 12_000)))]);
      const body = satDsi.info();
      return json(body, body.id ? 200 : 502, body.id ? { 'cache-control': 'public, max-age=60' } : { 'cache-control': 'no-store' });
    }
    if (path === '/api/satelite/tormentas') {
      // Cada tormenta vista por satélite, con sus señales (topes, U fría, salto de rayos) y su seguimiento.
      const id = url.searchParams.get('id');
      const vieja = calculado(id);
      if (vieja !== undefined) return json(vieja?.tormentas ?? { generatedAt: new Date().toISOString(), frame: id, time: null, flashesFrom: null, storms: [], reason: SIN_HISTORIA }, 200, { 'cache-control': 'public, max-age=3600' });
      const wait = (p: Promise<unknown>, ms: number) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
      await wait(Promise.all([sat.refresh(), gfs.get(), glm.refresh(Date.now(), 30), satDsi.refresh(Date.now())]), Math.max(waitBudgetMs, 12_000));
      return json(satStorms.get(id && /^\d{11}$/.test(id) ? id : null), 200, { 'cache-control': 'public, max-age=60' });
    }
    if (path === '/api/satelite/seguir') {
      // Una sola tormenta, de imagen en imagen, desde que se la ve hasta ahora (o hasta que se apagó).
      const id = url.searchParams.get('id') ?? '', lon = Number(url.searchParams.get('lon') || NaN), lat = Number(url.searchParams.get('lat') || NaN);
      if (!/^\d{11}$/.test(id) || !Number.isFinite(lon) || !Number.isFinite(lat)) return json({ error: 'falta qué tormenta seguir' }, 400);
      const s = await seguidor.de(id, lon, lat);
      return s ? json(s, 200, { 'cache-control': 'public, max-age=60' }) : json({ error: 'en esa imagen no hay una tormenta ahí' }, 404);
    }
    if (path.startsWith('/api/satelite/mapa3d')) {
      // Las nubes de toda la zona, para volar en 3D: la lista, cada imagen y la altura medida (shared/mapa3d.ts).
      const parte = path.slice('/api/satelite/mapa3d'.length), q = url.searchParams, zip = (b: Buffer | null) =>
        b ? new Response(new Uint8Array(b), { headers: { ...(parte ? { 'content-type': 'application/octet-stream', 'content-encoding': 'gzip' } : { 'content-type': 'application/json' }), 'cache-control': parte ? 'public, max-age=86400, immutable' : 'public, max-age=30' } }) : json({ error: 'todavía no hay imágenes para armarlo' }, parte ? 404 : 503, { 'cache-control': 'no-store' });
      if (parte === '/ir') return zip(await relieves.imagen(q.get('id') ?? '', q.get('paso') === '2' ? 2 : 1));
      if (parte === '/nubes') return zip(await relieves.medidas(Number(q.get('t'))));
      if (parte === '/lluvia') {
        // La de la imagen de ahora puede ser todavía la de 10 minutos antes: no se guarda para siempre.
        const l = await relieves.lluvia(q.get('id') ?? '');
        return l ? new Response(new Uint8Array(l), { headers: { 'content-type': 'application/octet-stream', 'content-encoding': 'gzip', 'cache-control': 'public, max-age=60' } }) : json({ error: 'sin lluvia para esa imagen' }, 404, { 'cache-control': 'no-store' });
      }
      if (parte === '/rayos') {
        const r = relieves.rayos3d(Number(q.get('t')));
        return r ? json(r, 200, { 'cache-control': 'public, max-age=300' }) : json({ error: 'no está esa imagen' }, 404, { 'cache-control': 'no-store' });
      }
      if (parte) return json({ error: 'no existe' }, 404);
      await Promise.race([Promise.all([sat.refresh(), gfs.get(), glm.refresh(Date.now(), 30), histSat?.lista, satNubes?.refresh()]), new Promise((r) => setTimeout(r, Math.max(waitBudgetMs, 12_000)))]);
      return zip(await relieves.mapa());
    }
    if (path === '/api/satelite/relieve') {
      const cielo = url.searchParams.has('cielo');
      // Tormentas en 3D: un recorte de la última hora y media alrededor de un punto.
      const lon = Number(url.searchParams.get('lon') || NaN), lat = Number(url.searchParams.get('lat') || NaN), km = Number(url.searchParams.get('km'));
      if (!(lon > SAT_REGION.w && lon < SAT_REGION.e && lat > SAT_REGION.s && lat < SAT_REGION.n) || !(RADIOS as readonly number[]).includes(km)) return json({ error: 'lugar fuera de la zona del satélite' }, 400);
      await Promise.race([Promise.all([sat.refresh(), gfs.get(), glm.refresh(Date.now(), 30), histSat?.lista, satNubes?.refresh()]), new Promise((r) => setTimeout(r, Math.max(waitBudgetMs, 12_000)))]);
      const r = await relieves.de(lon, lat, km, cielo);
      if (!r) return json({ error: 'todavía no hay imágenes para armarlo' }, 503, { 'cache-control': 'no-store' });
      return json(r, 200, { 'cache-control': 'public, max-age=60' });
    }
    if (path === '/api/satelite/traza') {
      // Por dónde pasaron los topes que sobresalen en las últimas 2 h.
      const id = url.searchParams.get('id');
      const vieja = calculado(id);
      if (vieja !== undefined) return json(vieja?.traza ?? { frame: id, topes: [] }, 200, { 'cache-control': 'public, max-age=3600' });
      return json(peligros.traza(id && /^\d{11}$/.test(id) ? id : null), 200, { 'cache-control': 'public, max-age=60' });
    }
    if (path === '/api/satelite/topes') {
      const id = url.searchParams.get('id');
      const vieja = calculado(id);
      if (vieja !== undefined) return json(vieja?.topes ?? { generatedAt: new Date().toISOString(), frame: id, time: null, gfs: null, flashesFrom: null, tops: [], reason: SIN_HISTORIA }, 200, { 'cache-control': 'public, max-age=3600' });
      const wait = (p: Promise<unknown>, ms: number) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
      await wait(Promise.all([sat.refresh(), gfs.get(), glm.refresh(Date.now(), 15)]), Math.max(waitBudgetMs, 12_000));
      const body = satTops.get(id && /^\d{11}$/.test(id) ? id : null);
      return json(body, 200, { 'cache-control': 'public, max-age=60' });
    }
    if (path === '/api/satelite/movimiento') {
      // Cuánto se corrieron las nubes entre dos imágenes, para que la animación las desplace (shared/movimiento.ts).
      const [a, b] = ['a', 'b'].map((k) => Number(url.searchParams.get(k)));
      if (!(b > a) || b - a > MOV_MAX_MS) return json({ error: 'horas inválidas' }, 400);
      const m = movs.entre(a, b);
      if (!m) return json({ error: 'de esa hora no hay imagen' }, 404);
      return new Response(new Uint8Array(m), { headers: { 'content-type': 'application/octet-stream', 'content-encoding': 'gzip', 'cache-control': 'public, max-age=86400, immutable' } });
    }
    if (path === '/api/satelite/punto') {
      // Todo lo que se sabe de un punto: tope de la nube, lluvia estimada, tipo de precipitación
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
        const f = cuadroDe(sat.frames(DIA_MIN).frames, q.get('t') ? t : null);
        id = f?.id ?? '';
      }
      const end = Math.min(t, glm.latest() || t);
      const fl = glm.flashesBetween(end - 15 * 60_000, end);
      let rayos: { n: number; windowMin: number; lastMin: number | null } | null = null;
      if (fl) {
        const near = fl.filter((x) => countNear([x], lon, lat, 10) > 0);
        const last = near.reduce((m, x) => Math.max(m, x.t), 0);
        rayos = { n: near.length, windowMin: 15, lastMin: last ? Math.round((end - last) / 6000) / 10 : null };
      }
      const rrDe = rain.at(t);
      let ot: { btK: number; anvilK: number; flashes: number | null; km: number; uv: { diffK: number; km: number } | null } | null = null;
      if (id) {
        const cos = Math.cos((lat * Math.PI) / 180);
        for (const x of satTops.get(id).tops) {
          const km = Math.hypot((x.lon - lon) * 111.32 * cos, (x.lat - lat) * 111.32);
          if (km <= 15 && (!ot || km < ot.km)) ot = { btK: x.btK, anvilK: x.anvilK, flashes: x.flashes, km: Math.round(km), uv: x.uv ? { diffK: x.uv.diffK, km: x.uv.km } : null };
        }
      }
      return json({ frame: id || null, tC: id ? sat.value(id, lon, lat) : null, wvC: id ? sat.vaporValue(id, lon, lat) : null, dsi: now - t < 35 * 60_000 ? satDsi.value(lon, lat) : null, tend: id ? sat.topTrend(id, lon, lat) : null, rr: rain.value(rrDe, lon, lat), rrF: rain.factor(lon, lat), rrT: rrDe ? new Date(idTime(rrDe)).toISOString() : null, acum: now - t < 35 * 60_000 ? rain.sums(lon, lat) : null, tipo: rain.tipo(rrDe, lon, lat) ?? tipoEn(lon, lat), rayos, ot }, 200, { 'cache-control': 'public, max-age=30' });
    }
    const m = SAT_TILE_RE.exec(path);
    if (m) {
      const [z, x, y] = m.slice(3).map(Number);
      if (z > 10 || x >= 2 ** z || y >= 2 ** z) return new Response(null, { status: 400 });
      const t = m[1] === 'cape' ? satDsi.tile(m[2], z, x, y) : sat.tile(m[1] as 'foto' | 'ir' | 'wv', m[2], z, x, y);
      if (t.status === 204) return new Response(null, { status: 204, headers: { 'cache-control': 'public, max-age=86400' } });
      if (!t.body) return new Response(null, { status: 404, headers: { 'cache-control': 'no-store' } });
      return new Response(new Uint8Array(t.body), { status: 200, headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400, immutable' } });
    }
    return new Response(null, { status: 404 });
  }

  return {
    async handle(req) {
      const url = new URL(req.url);
      const path = url.pathname;
      if (path.startsWith('/api/priv/')) return editor.handle(req);
      if (path.startsWith('/api/comunidad/')) return comunidad ? comunidad.handle(req) : json({ prendida: false, social: false, yo: null }, 200, { 'cache-control': 'no-store' });
      if (path === '/api/visita' && req.method === 'POST') {
        const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'x';
        return new Response(null, { status: (await estadisticas.visita(await req.json().catch(() => null), ip)) ? 204 : 400 });
      }
      if (path === '/api/comentarios' && req.method === 'POST') {
        const body = await req.json().catch(() => null);
        // La IP solo se usa en memoria para el freno; no se guarda.
        const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'x';
        const r = await comentarios.publicar(body, ip);
        return json(r.body, r.status, { 'cache-control': 'no-store' });
      }
      if (path === '/api/nubi' && req.method === 'POST') return nubiRoute(req);
      if (path.startsWith('/api/push/')) return pushRoute(req, path);
      const rd = /^\/api\/riesgo\/([0-2])$/.exec(path)?.[1];
      if (path === '/api/avisos/historia') return avisosHistoria(req);
      if (path === '/api/riesgo/vivo') {
        await Promise.race([Promise.all([sat.refresh(), glm.refresh(Date.now(), 30)]).catch(() => null), new Promise((r) => setTimeout(r, 4000))]);
        const n = nucleosAhora(Date.now());
        if (!n) return json({ hora: null, capas: null }, 200, { 'cache-control': 'public, max-age=30' });
        return new Response((n.json ??= JSON.stringify(riesgoVivo(n.ns, n.hora))), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' } });
      }
      if (path === '/api/riesgo/ayer') {
        const r = await histRiesgo?.ayer();
        return r ? json(r, 200, { 'cache-control': 'public, max-age=600' }) : json({ error: 'De ayer no quedó un mapa guardado' }, 404, { 'cache-control': 'no-store' });
      }
      if (path === '/api/riesgo/cerca') {
        const lon = Number(url.searchParams.get('lon') ?? NaN), lat = Number(url.searchParams.get('lat') ?? NaN);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) return json({ error: 'lat/lon inválidos' }, 400);
        const n = nucleosAhora(Date.now());
        return json({ hora: n && new Date(n.hora).toISOString(), t: n && nucleoCerca(n.ns, lon, lat) }, 200, { 'cache-control': 'public, max-age=60' });
      }
      if (rd) {
        const r = await riesgo(Number(rd));
        if (!r) return json({ error: 'Los modelos todavía se están calculando' }, 503, { 'cache-control': 'no-store' });
        const h = { 'cache-control': 'public, max-age=300', etag: r.etag };
        if (req.headers.get('if-none-match') === r.etag) return new Response(null, { status: 304, headers: h });
        return new Response(r.json, { headers: { ...h, 'content-type': 'application/json; charset=utf-8' } });
      }
      if (path === '/api/modelos/punto') {
        if (!modelos) return json({ error: 'Los modelos no están disponibles en este servidor' }, 503);
        const lon = Math.round(Number(url.searchParams.get('lon')) * 100) / 100, lat = Math.round(Number(url.searchParams.get('lat')) * 100) / 100;
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) return json({ error: 'lat/lon inválidos' }, 400);
        const r = modelos.point(lon, lat), fs = [...new Set(r.models.flatMap((m) => m.days.map((d) => d.date)))].sort().slice(0, 3);
        const pot = await Promise.all(fs.map(async (f) => [f, (await potenciales.dia(f).catch(() => [])).map((c) => potencialEn(c, lon, lat))] as const));
        return json({ ...r, pot: Object.fromEntries(pot) }, 200, { 'cache-control': 'public, max-age=300' });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return path.startsWith('/api/') ? new Response(null, { status: 405 }) : null;
      if (path.startsWith('/api/lluvia/')) return lluviaRoute(url);
      if (path.startsWith('/api/sinoptica')) return sinopticaRoute(url);
      if (path === '/api/warnings') return warnings(req);
      if (path === '/api/lugar') return lugar(url);
      if (path === '/api/inicio') return inicioRoute(url);
      if (path === '/api/buscar') {
        const q = (url.searchParams.get('q') ?? '').slice(0, 60);
        return json({ lugares: buscar(q), fuente: FUENTE_LUGARES }, 200, { 'cache-control': 'public, max-age=86400' });
      }
      if (path === '/api/estaciones' || path.startsWith('/api/estaciones/')) return estacionesRoute(req, url);
      if (path === '/api/sondeos' || path.startsWith('/api/sondeos/')) return sondeosRoute(url);
      if (path === '/api/clima/mapas') {
        const v = await mapasClima?.response();
        return v ? json(v, 200, { 'cache-control': 'public, max-age=1800' }) : json({ error: mapasClima ? 'Se están armando los mapas' : 'No está disponible en este servidor' }, mapasClima ? 503 : 404, { 'cache-control': 'no-store' });
      }
      if (path === '/api/incendios') {
        if (!incendios) return json({ error: 'No está disponible en este servidor' }, 404, { 'cache-control': 'no-store' });
        const v = incendios.response();
        if (!v) void incendios.renovar();
        return v ? json(v, 200, { 'cache-control': 'public, max-age=120' }) : json({ error: 'Se está armando' }, 503, { 'cache-control': 'no-store' });
      }
      if (path === '/api/clima/historia' || path === '/api/clima/enso-mapa' || path === '/api/campo/mapas' || path === '/api/campo/punto') {
        if (!historiaClima || !campo) return json({ error: 'No está disponible en este servidor' }, 404, { 'cache-control': 'no-store' });
        const lon = Math.round(Number(url.searchParams.get('lon')) * 100) / 100, lat = Math.round(Number(url.searchParams.get('lat')) * 100) / 100, punto = path.endsWith('historia') || path.endsWith('punto');
        if (punto && !(lon >= -80 && lon <= -34 && lat >= -58 && lat <= -14)) return json({ error: 'Fuera de la zona' }, 400);
        const v = path === '/api/clima/historia' ? await historiaClima.punto(lon, lat) : path === '/api/clima/enso-mapa' ? await historiaClima.enso() : path === '/api/campo/mapas' ? await campo.mapa() : await campo.punto(lon, lat);
        return v ? json(v, 200, { 'cache-control': 'public, max-age=1800' }) : json({ error: 'Se está armando' }, 503, { 'cache-control': 'no-store' });
      }
      if (path === '/api/clima') return clima ? json(await clima.response(), 200, { 'cache-control': 'public, max-age=600' }) : json({ error: 'No está disponible en este servidor' }, 404);
      if (path === '/api/rios' || path.startsWith('/api/rios/')) return riosRoute(req, url);
      if (path === '/api/rayos') return rayos(url);
      if (path === '/api/rayos/hora') return rayosHora(url);
      if (path === '/api/rayos/cerca') {
        // Rayos cerca de un punto (la ubicación del usuario, redondeada a ~1 km; no se guarda).
        const lon = Math.round(Number(url.searchParams.get('lon')) * 100) / 100, lat = Math.round(Number(url.searchParams.get('lat')) * 100) / 100;
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) return json({ error: 'lat/lon inválidos' }, 400);
        await Promise.race([glm.refresh(Date.now(), 30), new Promise((r) => setTimeout(r, waitBudgetMs))]);
        return json(glm.near(lon, lat), 200, { 'cache-control': 'public, max-age=20' });
      }
      if (path === '/api/rayos/largos') {
        // Rayos largos y megarrayos (100 km o más) de la última media hora; con `min`, también los megarrayos de más atrás.
        const min = Number(url.searchParams.get('min'));
        await Promise.race([glm.refresh(Date.now(), 30), new Promise((r) => setTimeout(r, waitBudgetMs))]);
        return json(glm.largosDe((RR_HISTORY as readonly number[]).includes(min) ? min : 30), 200, { 'cache-control': 'public, max-age=30' });
      }
      if (path.startsWith('/api/satelite/')) return satelite(url);
      if (path === '/api/health') return json({ ok: true, sources: [...feeds.map((f) => f.status), ...vecinos.map((v) => v.status), rain.status, glm.status, sat.status] }, 200, { 'cache-control': 'no-store' });
      if (path.startsWith('/api/')) return json({ error: 'no existe' }, 404);
      return null;
    },
  };
}
