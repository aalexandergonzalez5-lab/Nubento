import { AvisosCelu } from './ui/avisos-celu.ts';
// MapLibre (≈1 MB) se carga de forma dinámica: el panel con los avisos aparece
// sin esperar a que el navegador descargue y compile el motor del mapa.
import { densidad, liviano, marcarLiviano, vigilar } from './map/fluidez.ts';
import type { IControl, LngLat, Map as MlMap, MapMouseEvent, Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre 6 busca su worker junto a su propio módulo; con Vite hay que indicarlo explícitamente.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import './styles.css';
import type { SourceStatus, WarningFeature, WarningsResponse } from '../shared/warnings.ts';
import { infoBtn, infoText, installInfo } from './ui/info.ts';
import { cambiarFondo } from './map/cambiar.ts';
import { loadBasemap, type BaseId, type PreparedStyle, type Theme } from './map/basemaps.ts';

const SMN_ATTRIBUTION = 'Avisos: <a href="https://www.smn.gob.ar/" target="_blank" rel="noopener">SMN</a> (CC BY 4.0)';
import { addWarningLayers, avisosListos, setWarningData, setAcpRelleno, setSimbolos, LEVEL_COLORS, ACP_COLORS, WARNING_FILL_LAYERS } from './warnings/layers.ts';
import { PAISES, type Pais, acpRelations, activeAt, dayOptions, dayStartOf, groupKey, groupWarnings, maxLevel, notExpired, onDay, olderAcpIds, relativeAgo, shortWhen, timeOptions, warningsAtPoint } from './warnings/logic.ts';
import { nubiSvg } from './asistente/personaje.ts';
import { NOMBRE, iconoSvg } from './warnings/iconos.ts';
import { LAPIZ } from './dibujo/icono.ts';
import type { ModoAnalisis } from './dibujo/modo.ts';
import { conCuenta, ponerRegistro } from './registro.ts';
import { FENOMENOS, fenomenoDe, type Fenomeno } from './warnings/fenomeno.ts';
import { pollWarnings } from './warnings/api.ts';
import { renderPanel, renderTabs, type PanelTab, type PointInfo } from './ui/panel.ts';
import { ModelsCard } from './ui/modelos.ts';
import type { CapasController, CapaInicio } from './capas/controller.ts';
import { ajustesView, applyPrefs, fondoView, loadPrefs, savePrefs, type Prefs } from './ui/ajustes.ts';
import { LS_BIENVENIDA, showAviso, showBienvenida } from './ui/bienvenida.ts';
import { showTour, tourInicio } from './ui/tour.ts';
import { showEscritorio } from './ui/escritorio.ts';
import { contarVisitas, uso } from './estadisticas.ts';
import { showComentarios } from './ui/comentarios.ts';
import { markSvg } from './ui/marca.ts';
import { RiosDatos } from './rios/datos.ts';
import { ponerRios, rioEn } from './rios/capa.ts';
import { VISTAS_RIO, rioColor, vistaRio } from './rios/ver.ts';
import type { RioPerfil } from './rios/perfil.ts';
import { rioInicio, riosAltos, riosTab, type ParteRios } from './rios/panel.ts';
import { leerNino, type NinoModel } from './rios/nino.ts';
import { leerEnGrafico } from './rios/curva.ts';
import { SondeosDatos } from './sondeos/datos.ts';
import { ponerSondeos, sondeoEn } from './sondeos/capa.ts';
import type { FiltroRios } from './rios/logic.ts';
import { alDia, type DiasCurva, type EstacionRio } from '../shared/rios.ts';
import { EstacionesDatos } from './estaciones/datos.ts';
import { estacionEn, ponerEstaciones } from './estaciones/capa.ts';
import type { EstacionMeteo, HistorialEstacion, Periodo } from '../shared/estaciones.ts';
import { historialHtml, leer as leerEstacion, type Medida } from './estaciones/historial.ts';
import { AvisosDe24h } from './warnings/historia.ts';
import { corteDe, dichoCorte, filtrar, recientes, verHtml, vistaDe, VISTAS, PRIMERA, type Grupo } from './estaciones/ver.ts';
import { fichaEstacion } from './estaciones/ficha.ts';
import { parseLink } from './capas/enlace.ts';
import { Inicio, type Destino, type Lugar } from './inicio/inicio.ts';

// ---------- estado ----------
const ARG_BOUNDS: [[number, number], [number, number]] = [[-74, -55.2], [-53.5, -21.7]];
const LS = { theme: 'nb.theme', loc: 'nb.lastLoc' };

/** Tormentas según los modelos (se vuelve a dibujar el panel cuando llegan los datos). */
const modelsCard = new ModelsCard(() => render());
/** Pantalla de inicio (se crea al arrancar). */
let inicio: Inicio | null = null;
const rios = new RiosDatos(() => render());
const sondeos = new SondeosDatos(() => render());
/** La pestaña y el diagrama se bajan recién al entrar. */
let sondUi: typeof import('./sondeos/ui.ts') | null = null;
/** Estación elegida en un ranking, esperando los datos para abrir su ficha. */
let estPendiente: string | null = null;
function abrirPendiente() {
  const id = estPendiente;
  if (!id || !map || !estaciones.data) return;
  estPendiente = null;
  const e = estaciones.una(id);
  if (e) return abrirEstacion(e);
  // Ya no está en el mapa (dejó de informar), pero su historial sirve.
  void fetch(`/api/estaciones/una?id=${encodeURIComponent(id)}`).then(async (r) => { if (r.ok && !inicio?.visible) abrirEstacion(await r.json()); }).catch(() => {});
}
const estaciones = new EstacionesDatos(() => {
  abrirPendiente();
  refreshMapData();
  estacionesBtn.sync();
  legends.sync();
  pintarVer();
});
const state = {
  /** Pestaña Ríos: estación abierta, filtros y cuántas filas se muestran. */
  rio: null as string | null,
  rioFiltro: 'altos' as FiltroRios,
  rioPerfil: null as RioPerfil | null,
  rioDias: 10 as DiasCurva,
  rioParte: 'ahora' as ParteRios,
  rioTop: 'crece',
  rioPuerto: 'ina-19',
  sond: { id: null as string | null, t: null as string | null },
  rioPais: null as EstacionRio['pais'] | null,
  rioTope: 30,
  data: null as WarningsResponse | null,
  error: null as string | null,
  theme: (localStorage.getItem(LS.theme) as Theme | null) ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro'),
  time: null as number | null, // null = ahora
  /** Alertas de todos los días juntas en el mapa (botón "Todos los días"). */
  allDays: false,
  /** Alertas de un día entero (medianoche hora argentina, botones "Por día"); null = no. */
  day: null as number | null,
  /** Si la persona eligió un momento. Mientras no, se muestran todas las alertas de hoy. */
  picked: false,
  user: null as { lon: number; lat: number } | null,
  probe: null as Lugar | null,
  selectedKey: null as string | null,
  /** País elegido en Alertas (se recuerda); null = todos. */
  pais: (localStorage.getItem('nb.pais') || null) as Pais | null,
  /** Tipo de alerta elegido; null = todos. Siempre arranca en tormenta. */
  fenomeno: 'tormenta' as Fenomeno | null,
  /** Pestaña elegida; null = la que corresponda (ACP si hay vigentes, si no Alertas). */
  tab: null as PanelTab | null,
  locating: false,
  /** Altura del panel en el celu: 0 bajado (solo las pestañas), 1 a media pantalla, 2 casi entero. */
  nivel: 0 as 0 | 1 | 2,
  /** Nombre del departamento del punto consultado, por clave "lat,lon" redondeada. */
  places: new Map<string, string | null>(),
};

const placeKey = (p: { lon: number; lat: number }) => `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;

/** Pide al servidor el departamento del punto (redondeado a ~1 km). No bloquea la UI. */
async function resolvePlace(p: { lon: number; lat: number }) {
  const k = placeKey(p);
  if (state.places.has(k)) return;
  state.places.set(k, null);
  try {
    const r = await fetch(`/api/lugar?lat=${p.lat.toFixed(2)}&lon=${p.lon.toFixed(2)}`);
    const j = await r.json();
    const l = j.lugar as { nombre: string; provincia: string } | null;
    state.places.set(k, l ? (l.provincia === 'Ciudad Autónoma de Buenos Aires' ? l.nombre : `${l.nombre}, ${l.provincia}`) : 'Mar o zona sin localidades');
    render();
  } catch {
    state.places.delete(k);
  }
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const panelBody = $('panel-body');
const panel = $('panel');
const handle = $('handle');
const statusBtn = $('status');
const timesNav = $('times');
const themeBtn = $('theme');
const ajustesBtn = $('ajustes-btn');
const ajustesDlg = $('ajustes');

const prefs = loadPrefs();
applyPrefs(prefs);
$('brand-mark').innerHTML = markSvg('m-top');
// Las ondas del logo se mueven mientras se cargan los datos.
document.documentElement.classList.add('cargando');

const isMobile = () => document.documentElement.dataset.modo === 'celu';
const effectiveNow = () => state.time ?? Date.now();
const delFenomeno = (f: WarningFeature) => !state.fenomeno || f.properties.kind === 'acp' || fenomenoDe(f.properties.event) === state.fenomeno;
/** Las alertas del país elegido en la pestaña Alertas (los ACP no se filtran). */
const countryFeatures = (): WarningFeature[] => {
  const all = everyFeature();
  return state.pais ? all.filter((f) => f.properties.kind === 'acp' || (f.properties.pais ?? 'AR') === state.pais) : all;
};
/** Las del país y del tipo (tormenta, viento…) elegidos. */
const allFeatures = (): WarningFeature[] => countryFeatures().filter(delFenomeno);
/** Todo lo recibido, también las zonas cargadas a mano (PRIV, marcadas ✎) y las completadas con la emisión anterior (↺). */
const everyFeature = (): WarningFeature[] => state.data?.data.features ?? [];
/**
 * Lo que se muestra: lo vigente en el momento elegido o, con "Todos los días", todas las alertas que siguen en pie
 * (vigentes o por empezar). Los ACP son siempre de ahora.
 */
const visibleFeatures = () => enMomento(allFeatures());
/** Los avisos como estaban a otra hora. */
const avisos24 = new AvisosDe24h(() => void (horaMapa !== null && ponerAvisosEnMapa()));
/** Hora del cuadro que se mira en el mapa (null: el último). */
let horaMapa: number | null = null;
/**
 * Lo que va en el mapa. Mirando para atrás: los avisos que estaban publicados a esa hora, con el mismo criterio (si se ven
 * los de todo el día, los de aquel día). Quien eligió un momento por venir sigue viendo ese momento.
 */
function avisosDelMapa(): WarningFeature[] {
  const t = horaMapa;
  if (t === null) return visibleFeatures();
  const fs = avisos24.en(t, everyFeature()).filter((f) => f.properties.kind === 'acp' || ((!state.pais || (f.properties.pais ?? 'AR') === state.pais) && delFenomeno(f)));
  const dia = state.day === dayStartOf(Date.now()) ? dayStartOf(t) : state.day;
  return fs.filter((f) => (f.properties.kind === 'acp' ? activeAt(f, t) : dia !== null ? onDay(f, dia, t) : state.allDays ? notExpired(f, t) : activeAt(f, state.time ?? t)));
}
let avisosPuestos = '';
/** Los interruptores del panel deciden qué se dibuja; la lista del panel no cambia. */
function ponerAvisosEnMapa(siempre = false) {
  if (!map?.getSource('nb-warnings')) return;
  const all = avisosDelMapa(), vis = all.filter((f) => (f.properties.kind === 'acp' ? prefs.mostrarAcp : prefs.mostrarAlertas)), k = vis.map((f) => f.properties.id).join();
  // Al animar se redibujan solo si cambió cuáles van.
  if (!siempre && k === avisosPuestos) return;
  avisosPuestos = k;
  const keys = new Set(vis.filter((f) => groupKey(f.properties) === state.selectedKey).map((f) => f.properties.id));
  setWarningData(map, vis, keys, olderAcpIds(all));
}
const enMomento = (fs: WarningFeature[]) => {
  const now = Date.now();
  const day = state.day;
  if (day !== null) return fs.filter((f) => (f.properties.kind === 'acp' ? activeAt(f, now) : onDay(f, day, now)));
  if (state.allDays) return fs.filter((f) => (f.properties.kind === 'acp' ? activeAt(f, now) : notExpired(f, now)));
  return fs.filter((f) => activeAt(f, effectiveNow()));
};

document.documentElement.dataset.theme = state.theme;
installInfo();

// ---------- mapa ----------
let map: MlMap;
let beforeId: string | undefined;
/** El fondo que está puesto (para cambiar solo eso). */
let fondoPuesto: PreparedStyle | null = null;
let fondoPedido = 0;
let ml: typeof import('maplibre-gl');
let userMarker: Marker | null = null;
let probeMarker: Marker | null = null;
let capas: CapasController | null = null;
marcarLiviano();
/** Mientras el editor de alertas elige departamentos, los toques en el mapa son suyos. */
let clickHook: ((e: MapMouseEvent) => boolean) | null = null;

async function initMap() {
  const saved = readSavedLoc();
  // Motor del mapa y estilo base en paralelo.
  const [mod, { CapasController }, prepared] = await Promise.all([import('maplibre-gl'), import('./capas/controller.ts'), loadBasemap(state.theme, prefs.mapaResaltado, prefs.mapaBase, prefs.mapaPueblos)]);
  ml = mod;
  ml.setWorkerUrl(workerUrl);
  beforeId = prepared.beforeId;
  fondoPuesto = prepared;
  map = new ml.Map({
    container: 'map',
    style: prepared.style,
    bounds: saved ? undefined : ARG_BOUNDS,
    center: saved ? [saved.lon, saved.lat] : undefined,
    zoom: saved ? 6.5 : undefined,
    fitBoundsOptions: { padding: 20 },
    minZoom: 2,
    maxZoom: 16,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    // Limitar la densidad de píxeles ahorra GPU/memoria en celulares con pantallas 3x.
    pixelRatio: densidad(),
    fadeDuration: liviano() ? 0 : 150,
    attributionControl: false,
  });
  vigilar(map);
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();

  // El estilo de OpenFreeMap ya declara su atribución (OpenFreeMap, OpenMapTiles, OSM); sumamos la del SMN.
  map.addControl(new ml.AttributionControl({ compact: true, customAttribution: SMN_ATTRIBUTION }), 'bottom-right');
  map.addControl(new LocateControl(), 'bottom-right');
  map.addControl(estacionesBtn, 'bottom-right');
  map.addControl(new FondoControl(), 'bottom-right');
  map.addControl(new NubiControl(), 'bottom-right');
  map.addControl(lapizBtn, 'bottom-right');
  map.addControl(new Boton3D(), 'bottom-right');
  map.addControl(new ml.NavigationControl({ showCompass: false }), 'bottom-right');
  map.addControl(new ml.ScaleControl({ unit: 'metric', maxWidth: 90 }), 'bottom-left');
  map.addControl(legends, 'bottom-left');

  // No 'load': ese espera a que baje todo el mapa base, y recién ahí se pedían las nubes. Así van a la par.
  map.once('style.load', () => {
    mapReady = true;
    if (state.user) ponerUsuario(state.user, false);
    placeProbe();
    comunidad?.enMapa(map, ml);
    // En pantallas chicas la atribución arranca plegada en el botón (i) para no tapar el mapa.
    if (isMobile()) map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
    addWarningLayers(map, beforeId, state.theme, prefs.acpRelleno, prefs.avisoSimbolos);
    refreshMapData();
    conDibujo.add(map);
    // Lo dibujado antes de recargar la página sigue ahí.
    if (sessionStorage.getItem('nb.dibujo')?.length! > 2) void cargarAnalisis();
    capas = new CapasController(map, () => beforeId, render, legends.capasHost);
    capas.setAlertsShown(prefs.mostrarAlertas);
    capas.setSplitHooks({
      basemap: () => loadBasemap(state.theme, prefs.mapaResaltado, prefs.mapaBase, prefs.mapaPueblos),
      pick: (lng, lat) => {
        if (analisis?.dibujando || capas?.tap(lng, lat, map.project([lng, lat])) || analisis?.activo) return;
        pickAt(new ml.LngLat(lng, lat));
      },
      dibujo: (m, si) => {
        if (si) conDibujo.add(m);
        else conDibujo.delete(m);
        if (si) analisis?.mapa(m);
        else analisis?.sacar(m);
      },
      conDibujos: () => analisis?.hay ?? false,
      lugar: () => state.probe ?? state.user,
      hora: (t) => {
        horaMapa = t;
        analisis?.otraHora();
        ponerAvisosEnMapa();
      },
      avisos: {
        ver: (k) => (k === 'acp' ? prefs.mostrarAcp : prefs.mostrarAlertas),
        poner: (k, si) => setPref(k === 'acp' ? 'mostrarAcp' : 'mostrarAlertas', si),
        listos: async () => {
          await avisos24.traer();
          await avisosListos();
        },
        falta: (t) => horaMapa !== null && avisos24.falta(t),
      },
    });
    // Link compartido (#r=lat,lng,zoom,vista): abrir en ese lugar y con lo mismo.
    const shared = parseLink(location.hash);
    if (shared) map.jumpTo({ center: [shared.lng, shared.lat], zoom: shared.zoom });
    void capas.init().then(() => {
      if (shared) {
        capas?.openShared(shared.product);
        history.replaceState(null, '', location.pathname + location.search);
      }
      capasListas = true;
      if (pendiente) {
        const f = pendiente;
        pendiente = null;
        f();
      }
      if (localStorage.getItem(LS_BIENVENIDA)) setTimeout(() => !inicio?.visible && showTour('mapa'), 900);
    });
  });

  map.on('click', (e) => {
    if (analisis?.dibujando || clickHook?.(e)) return;
    // Analizando el panel está cerrado: solo se abren las fichas que van sobre el mapa.
    const enPanel = !analisis?.activo;
    const rio = enPanel && riosEnMapa() ? rioEn(map, e.point) : null;
    if (rio) return abrirRio(rio, false);
    const sd = enPanel && state.tab === 'sondeos' ? sondeoEn(map, e.point) : null;
    if (sd) return abrirSondeo(sd, false);
    const est = prefs.mostrarEstaciones ? estaciones.una(estacionEn(map, e.point)) : null;
    if (est) return abrirEstacion(est);
    cerrarEstacion();
    if (capas?.tap(e.lngLat.lng, e.lngLat.lat, e.point) || !enPanel) return;
    pickAt(e.lngLat);
  });
  // Mientras el mapa acompaña a una tormenta se mueve en cada cuadro: se mira recién al parar.
  map.on('moveend', (e) => (e as { sigue?: boolean }).sigue || mirarEstaciones());
  mirarEstaciones();
  const setCursor = (c: string) => () => (map.getCanvas().style.cursor = c);
  for (const l of WARNING_FILL_LAYERS) {
    map.on('mouseenter', l, setCursor('pointer'));
    map.on('mouseleave', l, setCursor(''));
  }
}


async function switchTheme(to: Theme = state.theme === 'claro' ? 'oscuro' : 'claro') {
  state.theme = to;
  localStorage.setItem(LS.theme, state.theme);
  document.documentElement.dataset.theme = state.theme;
  await reloadStyle(true);
  renderThemeBtn();
}

/** Otro fondo, límites o localidades: cambia solo el fondo. Con otro tema (`todo`) también cambian los colores de las capas propias, así que se rearma. */
async function reloadStyle(todo = false) {
  if (!map) return;
  const n = ++fondoPedido;
  const prepared = await loadBasemap(state.theme, prefs.mapaResaltado, prefs.mapaBase, prefs.mapaPueblos);
  if (n !== fondoPedido) return; // ya se eligió otro
  const viejo = fondoPuesto;
  fondoPuesto = prepared;
  if (!todo && mapReady && viejo && cambiarFondo(map, viejo, prepared)) return void capas?.cambiarFondo();
  beforeId = prepared.beforeId;
  map.setStyle(prepared.style, { diff: false });
  map.once('style.load', () => {
    // Se cambió el tema mientras el mapa se abría: ya puso todo la primera carga.
    if (map!.getSource('nb-warnings')) return;
    addWarningLayers(map, beforeId, state.theme, prefs.acpRelleno, prefs.avisoSimbolos);
    refreshMapData();
    capas?.reattach();
    analisis?.mapa(map);
  });
}

function refreshMapData() {
  if (!map?.isStyleLoaded() && !map?.getSource('nb-warnings')) return;
  ponerAvisosEnMapa(true);
  // La estación elegida se ve siempre, con su hora en la ficha.
  ponerRios(map, riosEnMapa() ? (rios.data?.estaciones.filter((e) => prefs.datosViejos || e.id === state.rio || alDia(e, Date.now())) ?? null) : null, state.rio, state.theme, prefs.rioVer);
  ponerSondeos(map, state.tab === 'sondeos' ? (sondeos.data?.estaciones ?? null) : null, state.sond.id, state.theme, Date.now());
  ponerEstaciones(map, prefs.mostrarEstaciones ? estacionesVistas().map((f) => f.e) : null, vistaDe(prefs.estVer));
}

/** Las estaciones prendidas que tienen el dato elegido y pasan el filtro. */
function estacionesVistas() {
  const v = vistaDe(prefs.estVer);
  const es = estaciones.todas();
  return filtrar(prefs.datosViejos ? es : recientes(es, v, Date.now()), v, corteDe(v, prefs.estCorte));
}

/** Panel para elegir qué muestran las estaciones y desde qué valor. */
const estVer = document.createElement('section');
estVer.className = 'est-card est-ver';
estVer.hidden = true;
estVer.setAttribute('aria-label', 'Qué muestran las estaciones');
estVer.innerHTML = '<button type="button" class="est-x" aria-label="Cerrar">×</button><div class="est-scroll"></div>';
document.body.append(estVer);
function pintarVer() {
  if (estVer.hidden || !map) return;
  const v = vistaDe(prefs.estVer);
  const host = estVer.querySelector<HTMLElement>('.est-scroll')!;
  // Al rearmar no se pierde el foco del teclado.
  const a = document.activeElement as HTMLElement | null;
  const foco = a && host.contains(a) ? (['data-ev', 'data-ev-g', 'data-ev-k', 'data-ev-v'] as const).filter((k) => a.hasAttribute(k)).map((k) => `[${k}="${a.getAttribute(k)}"]`)[0] : null;
  const m = map.getBounds(), todas = estaciones.todas(), buenas = new Set(recientes(todas, v, Date.now()));
  const viejas = filtrar(todas, v, '').filter((f) => !buenas.has(f.e) && m.contains([f.e.lon, f.e.lat])).length;
  host.innerHTML = verHtml(v, corteDe(v, prefs.estCorte), estacionesVistas().filter((f) => m.contains([f.e.lon, f.e.lat])), Date.now(), { n: viejas, on: prefs.datosViejos });
  if (foco) host.querySelector<HTMLElement>(foco)?.focus({ preventScroll: true });
}
function abrirVer(on: boolean) {
  if (on) cerrarEstacion();
  estVer.hidden = !on;
  pintarVer();
}
estVer.addEventListener('click', (ev) => {
  const t = (ev.target as HTMLElement).closest('button');
  if (!t) return;
  if (t.matches('.est-x')) return abrirVer(false);
  const d = t.dataset;
  if (d.evG) setPref('estVer', PRIMERA[d.evG as Grupo] ?? VISTAS.find((v) => v.grupo === d.evG)!.id);
  else if (d.ev) setPref('estVer', d.ev);
  else if (d.evV !== undefined) setPref('datosViejos', !prefs.datosViejos);
  else if (d.evK !== undefined) setPref('estCorte', d.evK);
  else if (d.evE) {
    const e = estaciones.una(d.evE);
    if (!e) return;
    map.easeTo({ center: [e.lon, e.lat], zoom: Math.max(map.getZoom(), 7.5), duration: 600 });
    abrirEstacion(e);
  }
});

/** Las estaciones se bajan solo con el botón prendido. */
function mirarEstaciones() {
  if (!map) return;
  estacionesBtn.sync();
  pintarVer();
  estaciones.mirar(prefs.mostrarEstaciones);
}

/** Estación abierta: tarjeta fija abajo (un globito quedaría tapado por las barras en el celu) y un aro en el mapa. */
const estCard = document.createElement('section');
estCard.className = 'est-card';
estCard.hidden = true;
estCard.setAttribute('aria-label', 'Estación meteorológica');
document.body.append(estCard);
estCard.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  if (t.closest('.est-x')) return cerrarEstacion();
  const d = t.closest<HTMLElement>('[data-est-dias]')?.dataset.estDias;
  const m = t.closest<HTMLElement>('[data-est-med]')?.dataset.estMed;
  if (d) void cargarHistorial(Number(d) as Periodo);
  if (m) {
    estHist.medida = m as Medida;
    pintarHistorial();
  }
});
for (const ev of ['pointerdown', 'pointermove'] as const)
  estCard.addEventListener(ev, (e) => {
    const svg = (e.target as Element).closest<SVGSVGElement>('[data-est-graf]');
    if (svg && estHist.h) leerEstacion(svg, e.clientX, estHist.h, medidaVista());
  });
const estHist = { id: '', dias: 1 as Periodo, medida: 'temp' as Medida, h: null as HistorialEstacion | null, error: null as string | null, periodos: [1, 7, 30, 365] as Periodo[] };
/** La medida que se está dibujando (si la elegida no tiene datos, el bloque muestra otra). */
const medidaVista = () => (estCard.querySelector<HTMLElement>('[data-est-med][aria-pressed="true"]')?.dataset.estMed ?? estHist.medida) as Medida;
function pintarHistorial() {
  const el = estCard.querySelector('.est-hist');
  if (el) el.innerHTML = historialHtml(estHist);
}
async function cargarHistorial(dias: Periodo) {
  const id = estHist.id;
  Object.assign(estHist, { dias, h: null, error: null });
  pintarHistorial();
  let h: HistorialEstacion | null = null;
  let error: string | null = null;
  try {
    h = await estaciones.historial(id, dias);
  } catch (e) {
    error = (e as Error).message;
  }
  // Mientras llegaba se pudo tocar otra estación u otro período.
  if (estHist.id !== id || estHist.dias !== dias) return;
  Object.assign(estHist, { h, error, periodos: h?.periodos ?? estHist.periodos });
  pintarHistorial();
}
let estAro: Marker | null = null;
function cerrarEstacion() {
  estCard.hidden = true;
  estAro?.remove();
}
function abrirEstacion(e: EstacionMeteo) {
  estVer.hidden = true;
  estCard.innerHTML = `<button type="button" class="est-x" aria-label="Cerrar">×</button><div class="est-scroll">${fichaEstacion(e, Date.now())}<div class="est-hist"></div></div>`;
  estCard.hidden = false;
  Object.assign(estHist, { id: e.id, periodos: [1, 7, 30, 365] });
  // El historial arranca en lo que se está mirando en el mapa.
  const v = vistaDe(prefs.estVer);
  estHist.medida = v.medida;
  void cargarHistorial(/7d$|mm48|mm72/.test(v.id) ? 7 : 1);
  estAro ??= new ml.Marker({ element: dotEl('est-aro', 'Estación elegida') });
  estAro.setLngLat([e.lon, e.lat]).addTo(map);
}

const ninoModelo = (): NinoModel => ({ ...(state.rioParte === 'nino' ? rios.nino() : { data: null, error: false }), estaciones: rios.data?.estaciones ?? [], puerto: state.rioPuerto, now: Date.now() });
const diasRio = (e: EstacionRio): DiasCurva => (e.fuente === 'INA' ? state.rioDias : 10);
/** Los ríos se ven con su interruptor prendido o mientras se mira la pestaña. */
const riosEnMapa = () => prefs.mostrarRios || state.tab === 'rios';

/** Abre la ficha de una estación; `mover` lleva el mapa hasta ahí. */
function abrirRio(id: string | null, mover = true) {
  state.rio = id;
  const e = rios.estacion(id);
  if (e) {
    state.tab = 'rios';
    setExpanded(true, false);
    if (mover && e.lon !== null && e.lat !== null) map?.easeTo({ center: [e.lon, e.lat], zoom: Math.max(map.getZoom(), 8), padding: sheetPadding(), duration: 700 });
  }
  render();
  if (e) panelBody.querySelector('.rio-ficha')?.scrollIntoView({ block: 'start' });
}

/** Abre el sondeo de un observatorio (el último), o vuelve a la lista. */
function abrirSondeo(id: string | null, mover = true) {
  state.sond = { id, t: null };
  const e = sondeos.data?.estaciones.find((x) => x.id === id);
  if (e) {
    setExpanded(true, false);
    if (mover) map?.easeTo({ center: [e.lon, e.lat], zoom: Math.max(map.getZoom(), 5), padding: sheetPadding(), duration: 700 });
  }
  panelBody.scrollTop = 0;
  render();
}
function sondeosHtml() {
  sondeos.pedir();
  if (!sondUi) {
    void import('./sondeos/ui.ts').then((m) => {
      sondUi = m;
      render();
    });
    return '<p class="empty-msg muted">Cargando los sondeos…</p>';
  }
  return sondUi.sondeosTab({ data: sondeos.data, error: sondeos.error, now: Date.now(), punto: state.probe ?? state.user, ...state.sond, perfil: (id, t) => sondeos.perfil(id, t) });
}

function sheetPadding() {
  // Con la pantalla dividida todos los mapas comparten el centro: sin márgenes.
  if (Number(document.documentElement.dataset.split) > 1) return { top: 0, bottom: 0, left: 0, right: 0 };
  if (isMobile()) {
    // La altura a la que va, no la de este instante: el panel sube con una animación.
    const h = altoPanel(state.nivel);
    return { top: 120, bottom: h + 20, left: 30, right: 30 };
  }
  return { top: 110, bottom: 40, left: 40, right: panel.getBoundingClientRect().width + 40 };
}

function focusGroup(key: string) {
  state.selectedKey = state.selectedKey === key ? null : key;
  const g = groupWarnings(visibleFeatures()).find((x) => x.key === key);
  if (g?.bbox && state.selectedKey) {
    if (isMobile()) setExpanded(false, false);
    map.fitBounds([[g.bbox[0], g.bbox[1]], [g.bbox[2], g.bbox[3]]], { padding: sheetPadding(), maxZoom: 9, duration: 700 });
  }
  render();
}

function dotEl(cls: string, label: string) {
  const el = document.createElement('div');
  el.className = cls;
  el.setAttribute('aria-label', label);
  return el;
}

/** Elegir un punto (tocando el mapa o un panel de la pantalla dividida). */
function pickAt(ll: LngLat) {
  state.probe = { lon: ll.lng, lat: ll.lat };
  // ¿se tocó un aviso? → se resalta su grupo (si el punto está a la vista del mapa principal)
  const pt = map.project(ll);
  const hit = map.queryRenderedFeatures(pt, { layers: WARNING_FILL_LAYERS.filter((l) => map.getLayer(l)) });
  state.selectedKey = hit.length ? groupKey(hit[0].properties as WarningFeature['properties']) : null;
  placeProbe();
  setNivel(1, false);
  render();
}

function placeProbe() {
  if (!mapReady) return;
  capas?.setProbe(state.probe ? [state.probe.lon, state.probe.lat] : null);
  if (!state.probe) {
    probeMarker?.remove();
    probeMarker = null;
    return;
  }
  if (!probeMarker) probeMarker = new ml.Marker({ element: dotEl('probe', 'Punto elegido'), anchor: 'center' });
  probeMarker.setLngLat([state.probe.lon, state.probe.lat]).addTo(map);
}

// ---------- ubicación ----------
/** Aviso de rayos cerca de tu ubicación (cuando la compartís). */
function readSavedLoc(): { lon: number; lat: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(LS.loc) ?? 'null');
    return v && Number.isFinite(v.lon) && Number.isFinite(v.lat) ? v : null;
  } catch {
    return null;
  }
}

/** Quien espera la ubicación (la campanita de avisos). */
let locateWaiters: ((p: { lon: number; lat: number } | null) => void)[] = [];
const locateDone = (p: { lon: number; lat: number } | null) => {
  for (const w of locateWaiters) w(p);
  locateWaiters = [];
};
function locateAsync(): Promise<{ lon: number; lat: number } | null> {
  return new Promise((r) => {
    locateWaiters.push(r);
    locate();
  });
}

/** Lugar elegido escribiendo la localidad (bienvenida), si no se usa el GPS. */
const LS_LUGAR = 'nb.lugar';

/** Fija «tu ubicación» (del GPS o elegida de la lista): punto, marcador y mapa. */
let mapReady = false;
function applyUser(p: { lon: number; lat: number }, fly = true) {
  state.user = { lon: p.lon, lat: p.lat };
  state.probe = null;
  placeProbe();
  // Se guarda redondeada (~1 km) solo en este dispositivo, para abrir más rápido la próxima vez.
  localStorage.setItem(LS.loc, JSON.stringify({ lon: +p.lon.toFixed(2), lat: +p.lat.toFixed(2) }));
  // El mapa puede no estar cargado todavía: su marcador se pone cuando esté.
  if (mapReady) ponerUsuario(state.user, fly);
  render();
}
function ponerUsuario(p: { lon: number; lat: number }, fly: boolean) {
  if (!userMarker) userMarker = new ml.Marker({ element: dotEl('user-dot', 'Tu ubicación') });
  userMarker.setLngLat([p.lon, p.lat]).addTo(map);
  if (fly) map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 8), padding: sheetPadding(), duration: 800 });
}

/** Con permiso y la web a la vista, tu punto se mueve con vos (por si vas en la ruta), y los avisos también. Sin GPS si elegiste un lugar. */
let gpsVivo: number | null = null;
function seguirme() {
  const va = !document.hidden && localStorage.getItem(LS_LUGAR) === null;
  if (!va) {
    if (gpsVivo !== null) navigator.geolocation.clearWatch(gpsVivo);
    gpsVivo = null;
    return;
  }
  gpsVivo ??= navigator.geolocation.watchPosition(
    ({ coords: c }) => {
      if (localStorage.getItem(LS_LUGAR) !== null) return seguirme();
      const u = state.user, p = { lon: c.longitude, lat: c.latitude };
      const m = u ? Math.hypot((p.lon - u.lon) * Math.cos((p.lat * Math.PI) / 180), p.lat - u.lat) * 111_200 : Infinity;
      // Quieto, el GPS baila unos metros: no se redibuja por eso.
      if (m > Math.max(30, Math.min(c.accuracy, 500))) {
        state.user = p;
        if (mapReady) ponerUsuario(p, false);
        if (!u || p.lon.toFixed(2) !== u.lon.toFixed(2) || p.lat.toFixed(2) !== u.lat.toFixed(2)) {
          localStorage.setItem(LS.loc, JSON.stringify({ lon: +p.lon.toFixed(2), lat: +p.lat.toFixed(2) }));
          render();
          inicio?.actualizar();
        }
      }
      void avisos.mover(p);
    },
    (e) => {
      // Sin señal un rato (un túnel) sigue intentando; sin permiso, se deja.
      if (e.code === e.PERMISSION_DENIED && gpsVivo !== null) {
        navigator.geolocation.clearWatch(gpsVivo);
        gpsVivo = null;
      }
    },
    { enableHighAccuracy: true, maximumAge: 10_000 },
  );
}
let conGps = false;
document.addEventListener('visibilitychange', () => {
  if (conGps) seguirme();
});

function locate() {
  if (!('geolocation' in navigator)) {
    state.error = 'Este navegador no permite obtener la ubicación.';
    render();
    locateDone(null);
    return;
  }
  state.locating = true;
  render();
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      state.locating = false;
      // Con GPS, el lugar elegido de la lista deja de usarse.
      localStorage.removeItem(LS_LUGAR);
      applyUser({ lon: pos.coords.longitude, lat: pos.coords.latitude });
      locateDone(state.user);
      conGps = true;
      seguirme();
    },
    (err) => {
      state.locating = false;
      locateDone(null);
      state.error = err.code === err.PERMISSION_DENIED ? 'Permiso de ubicación denegado. Podés tocar el mapa para consultar un lugar.' : 'No se pudo obtener la ubicación.';
      render();
    },
    { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
  );
}

class LocateControl implements IControl {
  private el = document.createElement('div');
  onAdd() {
    this.el.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    this.el.innerHTML = `<button type="button" class="locate-btn" title="Mi ubicación" aria-label="Ir a mi ubicación"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="currentColor"/><circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>`;
    this.el.querySelector('button')!.addEventListener('click', locate);
    return this.el;
  }
  onRemove() {
    this.el.remove();
  }
}

/** Botón de las capas: elegir el mapa de fondo (topográfico, relieve, foto…). */
class FondoControl implements IControl {
  private el = document.createElement('div');
  onAdd() {
    this.el.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    this.el.innerHTML = `<button type="button" class="locate-btn fondo-btn" title="Mapa de fondo" aria-label="Elegir el mapa de fondo" aria-haspopup="dialog"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="m3.5 12.2 8.5 4.7 8.5-4.7M3.5 16.2l8.5 4.7 8.5-4.7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
    this.el.querySelector('button')!.addEventListener('click', () => openAjustes(true, true));
    return this.el;
  }
  onRemove() {
    this.el.remove();
  }
}

/** Botón del termómetro: estaciones en el mapa, con un toque. */
class EstacionesControl implements IControl {
  private el = document.createElement('div');
  constructor() {
    this.el.className = 'maplibregl-ctrl maplibregl-ctrl-group est-ctrl';
    this.el.innerHTML = `<div class="est-cuales" hidden><button type="button" class="est-que" data-est-ver aria-haspopup="dialog"></button></div><button type="button" class="locate-btn est-btn" title="Estaciones meteorológicas" aria-label="Estaciones meteorológicas en el mapa"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M9 13.6V5a3 3 0 0 1 6 0v8.6a5 5 0 1 1-6 0Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 8v8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="17.6" r="2.2" fill="currentColor"/></svg></button>`;
    this.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b?.hasAttribute('data-est-ver')) abrirVer(true);
      else if (b) {
        setPref('mostrarEstaciones', !prefs.mostrarEstaciones);
        if (prefs.mostrarEstaciones) abrirVer(true);
      }
    });
    this.sync();
  }
  sync() {
    const b = this.el.querySelector('.est-btn')!;
    b.setAttribute('aria-pressed', String(prefs.mostrarEstaciones));
    this.el.querySelector<HTMLElement>('.est-cuales')!.hidden = !prefs.mostrarEstaciones;
    const v = vistaDe(prefs.estVer);
    const c = corteDe(v, prefs.estCorte);
    this.el.querySelector('[data-est-ver]')!.textContent = `${v.nombre}${c ? ` · ${dichoCorte(c, v.un)}` : ''} ▾`;
    b.classList.toggle('cargando', prefs.mostrarEstaciones && !estaciones.data && !estaciones.error);
  }
  onAdd() {
    return this.el;
  }
  onRemove() {
    this.el.remove();
  }
}
const estacionesBtn = new EstacionesControl();

/** «Preguntarle a Nubi» desde un sondeo. */
document.addEventListener('nb-nubi', (e) => {
  const { q, sondeo, lat, lon } = (e as CustomEvent).detail;
  void inicio?.charlar(q, { ...sondeo, lat, lon });
});

// ---------- modo análisis: dibujar sobre el mapa ----------
let analisis: ModoAnalisis | null = null;
/** El mapa principal y los paneles de la pantalla dividida. */
const conDibujo = new Set<MlMap>();
async function cargarAnalisis() {
  const { ModoAnalisis } = await import('./dibujo/modo.ts');
  if (!analisis) {
    analisis = new ModoAnalisis({ hora: () => capas?.horaVista ?? null, rayos: (f) => capas?.rayosEn(f) ?? null, yo: () => state.user }, () => lapizBtn.sync());
    for (const m of conDibujo) analisis.mapa(m);
    lapizBtn.sync();
  }
  return analisis;
}
async function analizar() {
  if (!analisis?.hay && !(await conCuenta('analisis'))) return;
  uso('analisis');
  cerrarEstacion();
  abrirVer(false);
  (await cargarAnalisis()).abrir();
}
document.addEventListener('nb-analizar', () => void analizar());

class LapizControl implements IControl {
  private el = document.createElement('div');
  constructor() {
    this.el.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    this.el.innerHTML = `<button type="button" class="locate-btn lapiz-btn" title="Modo análisis" aria-label="Modo análisis: dibujar en el mapa">${LAPIZ}</button>`;
    this.el.querySelector('button')!.addEventListener('click', () => document.dispatchEvent(new CustomEvent('nb-analizar')));
  }
  /** Un puntito si quedó algo dibujado. */
  sync() {
    this.el.querySelector('button')!.classList.toggle('con', analisis?.hay ?? false);
  }
  onAdd() {
    return this.el;
  }
  onRemove() {
    this.el.remove();
  }
}
const lapizBtn = new LapizControl();

/** Nubi también está en el mapa. */
/** Las nubes en 3D, donde esté mirando el mapa. */
class Boton3D implements IControl {
  private el = document.createElement('div');
  onAdd() {
    this.el.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    this.el.innerHTML = '<button type="button" class="b3d" title="Ver las nubes en 3D" aria-label="Ver las nubes en 3D">3D</button>';
    this.el.querySelector('button')!.addEventListener('click', () => {
      const c = map.getCenter(), u = state.user, aca = u && map.getBounds().contains([u.lon, u.lat]) ? u : { lon: c.lng, lat: c.lat };
      void abrir3D({ modo: 'nubes', lon: aca.lon, lat: aca.lat });
    });
    return this.el;
  }
  onRemove() {
    this.el.remove();
  }
}
class NubiControl implements IControl {
  private el = document.createElement('div');
  onAdd() {
    this.el.className = 'maplibregl-ctrl maplibregl-ctrl-group nubi-ctrl';
    this.el.innerHTML = `<button type="button" title="Preguntale a Nubi" aria-label="Preguntale a Nubi">${nubiSvg('hola', 'nu-gm')}</button>`;
    this.el.querySelector('button')!.addEventListener('click', () => void inicio?.charlar());
    return this.el;
  }
  onRemove() {
    this.el.remove();
  }
}

/** Una sola tarjeta de referencias: escala de la lluvia y capas arriba y niveles de aviso abajo. Se puede minimizar. */
class LegendControl implements IControl {
  private el = document.createElement('div');
  readonly capasHost = document.createElement('div');
  constructor() {
    this.el.className = 'maplibregl-ctrl legends';
    const sw = (c: { fill: string; line: string }, extra = '') => `<i style="background:${c.fill};border-color:${c.line}"${extra}></i>`;
    this.el.innerHTML = `
      <button type="button" class="lg-toggle" data-lg="toggle"></button>
      <div class="lg-warn" role="group" aria-label="Referencias de avisos del SMN">
        <div class="lg-row" data-k="al"><span class="lg-k">Alertas</span>
          <span>${sw(LEVEL_COLORS.amarillo)}Amarilla</span><span>${sw(LEVEL_COLORS.naranja)}Naranja</span><span>${sw(LEVEL_COLORS.rojo)}Roja</span>${infoBtn('l-al', 'las alertas')}</div>
        <div class="lg-row" data-k="ico"><span class="lg-k">Puede traer</span>${(['lluvia', 'granizo', 'viento'] as const).map((x) => `<span>${iconoSvg(x, '', true)}${NOMBRE[x]}</span>`).join('')}</div>
        ${infoText('l-al', 'Pronóstico del SMN por zonas. Amarilla: puede causar daños o molestias. Naranja: puede ser peligroso. Roja: excepcional, muy peligroso. El ícono grande dice el fenómeno; los chicos, qué más puede traer según el texto del aviso.')}
        <div class="lg-row" data-k="acp"><span class="lg-k">ACP</span>
          <span><i class="acp" style="--c:${ACP_COLORS.fuertes}"></i>Fuerte</span><span><i class="acp" style="--c:${ACP_COLORS.severas}"></i>Severo</span>${infoBtn('l-acp', 'los ACP')}</div>
        ${infoText('l-acp', 'Avisos a Corto Plazo: tormentas que el SMN ya detectó, con la zona por donde pueden pasar en la próxima hora o dos. Se dibujan con borde (el relleno se prende en Ajustes).')}
        <div class="lg-row lg-rios" hidden></div>
        <div class="lg-row lg-est" hidden><span class="lg-k">Estaciones</span><span class="lg-est-t"></span>${infoBtn('l-est', 'las estaciones')}</div>
        ${infoText('l-est', 'El número es lo que midió cada estación. Para cambiar el dato (ráfaga máxima, lluvia…) usá el botón que está al lado del termómetro. La punta, cuando aparece, muestra hacia dónde va el viento. Tocá una para ver todos los datos. Son del SMN, la Red Hidrológica Nacional, INUMET, la DMH y aeropuertos. Las apagadas tienen más de 2 horas.')}
      </div>`;
    this.capasHost.className = 'lg-capas';
    this.el.prepend(this.capasHost);
    // Minimizada, tocar cualquier parte de la tarjeta la despliega.
    this.el.addEventListener('click', (e) => {
      if (prefs.refMin || (e.target as HTMLElement).closest('[data-lg="toggle"]')) setPref('refMin', !prefs.refMin);
    });
    this.sync();
  }
  sync() {
    const b = this.el.querySelector<HTMLButtonElement>('.lg-toggle')!;
    b.textContent = prefs.refMin ? '+' : '−';
    b.setAttribute('aria-label', prefs.refMin ? 'Mostrar referencias completas' : 'Minimizar referencias');
    b.setAttribute('aria-expanded', String(!prefs.refMin));
    // Con un tipo elegido, el mapa muestra solo ese: que se lea acá.
    this.el.querySelector<HTMLElement>('[data-k="al"] .lg-k')!.textContent = state.fenomeno ? `Alertas · ${FENOMENOS[state.fenomeno].nombre}` : 'Alertas';
    // Lo que está oculto en el mapa se ve tachado en las referencias.
    const lr = this.el.querySelector<HTMLElement>('.lg-rios')!, x = vistaRio(prefs.rioVer);
    lr.hidden = !riosEnMapa();
    const refs: [string, string][] = x.escala.length ? x.escala.map(([, c, l]) => [c, l]) : [[rioColor(0), 'Normal'], [rioColor(2), 'Alerta'], [rioColor(3), 'Evacuación'], [rioColor(null), 'Sin nivel']];
    lr.innerHTML = `<span class="lg-k">Ríos${x === VISTAS_RIO[0] ? '' : ` · ${x.nombre}`}</span>${refs.map(([c, l]) => `<span><i class="rio" style="background:${c}"></i>${l}</span>`).join('')}`;
    this.el.querySelector<HTMLElement>('.lg-est')!.hidden = !prefs.mostrarEstaciones;
    this.el.querySelector<HTMLElement>('.lg-est-t')!.innerHTML = estaciones.error ? 'no se pudieron cargar' : estaciones.data ? `${vistaDe(prefs.estVer).nombre}${vistaDe(prefs.estVer).un ? `, en ${vistaDe(prefs.estVer).un}` : ''}` : 'cargando…';
    for (const el of this.el.querySelectorAll<HTMLElement>('[data-k]'))
      el.classList.toggle('off', el.dataset.k === 'acp' ? !prefs.mostrarAcp : !prefs.mostrarAlertas);
  }
  onAdd() {
    return this.el;
  }
  onRemove() {
    this.el.remove();
  }
}

const legends = new LegendControl();

// ---------- ajustes ----------
function setPref<K extends keyof typeof prefs>(k: K, v: (typeof prefs)[K]) {
  prefs[k] = v;
  savePrefs(prefs);
  applyPrefs(prefs);
  if (k === 'mapaResaltado' || k === 'mapaBase' || k === 'mapaPueblos') void reloadStyle();
  if (k === 'acpRelleno' && map) setAcpRelleno(map, prefs.acpRelleno);
  if (k === 'avisoSimbolos' && map) setSimbolos(map, prefs.avisoSimbolos);
  if (k === 'refMin' || k === 'mostrarAcp' || k === 'mostrarAlertas' || k === 'mostrarRios' || k === 'rioVer' || k === 'mostrarEstaciones' || k === 'estVer') legends.sync();
  if (k === 'mostrarEstaciones' || k === 'estVer' || k === 'estCorte' || k === 'datosViejos') {
    if (!v && k !== 'estCorte' && k !== 'datosViejos') cerrarEstacion();
    if (!prefs.mostrarEstaciones) estVer.hidden = true;
    mirarEstaciones();
    estacionesBtn.sync();
    refreshMapData();
  }
  if (k === 'mostrarAlertas' || k === 'mostrarAcp') capas?.setAlertsShown(prefs.mostrarAlertas);
  if (k === 'modo') {
    setExpanded(false, false);
    map?.resize();
  }
  renderAjustes();
  render();
}

// Botón «Alertas» de los accesos rápidos del mapa.
document.addEventListener('nb-alertas', (e) => setPref('mostrarAlertas', Boolean((e as CustomEvent<boolean>).detail)));

/** `fondo`: solo la hoja para elegir el mapa de fondo. */
function openAjustes(open: boolean, fondo = false) {
  const deFondo = ajustesDlg.classList.contains('fondo');
  ajustesDlg.hidden = !open;
  ajustesDlg.classList.toggle('fondo', open && fondo);
  if (open) {
    renderAjustes();
    ajustesDlg.querySelector<HTMLElement>('[data-aj="close"]')?.focus();
  } else (deFondo ? document.querySelector<HTMLElement>('.fondo-btn') : ajustesBtn)?.focus();
}

function renderAjustes() {
  if (!ajustesDlg.hidden) ajustesDlg.innerHTML = (ajustesDlg.classList.contains('fondo') ? fondoView : ajustesView)(prefs, state.theme);
}

/** La lupa de arriba: ir a cualquier localidad y ver todo lo de ahí, sin cambiar tu ubicación. */
function verLugar() {
  showBienvenida($('welcome'), {
    ver: (l) => {
      const lugar = { lon: l.lon, lat: l.lat, nombre: `${l.nombre}, ${l.provincia}` };
      inicio?.recordar(lugar);
      if (inicio?.visible) return mirarLugar(lugar);
      state.probe = lugar;
      state.selectedKey = null;
      placeProbe();
      state.tab = 'inicio';
      setNivel(1, false);
      map?.easeTo({ center: [l.lon, l.lat], zoom: Math.max(map.getZoom(), 8), padding: sheetPadding(), duration: 800 });
      render();
    },
    locate: locateAsync,
    setPlace: () => {},
    push: AvisosCelu.disponible(),
    activar: () => avisos.activar(),
    done: () => {},
  });
}
$('buscar-btn').addEventListener('click', verLugar);

/** Otro lugar en la pantalla de inicio (null: volver a tu zona). */
function mirarLugar(l: Lugar | null) {
  state.probe = l;
  state.selectedKey = null;
  placeProbe();
  if (l) map?.jumpTo({ center: [l.lon, l.lat], zoom: Math.max(map.getZoom(), 7) });
  render();
  inicio?.actualizar();
}

function welcome(soloLugar = false) {
  showBienvenida($('welcome'), {
    soloLugar,
    locate: locateAsync,
    setPlace: (l) => {
      localStorage.setItem(LS_LUGAR, JSON.stringify({ lon: +l.lon.toFixed(2), lat: +l.lat.toFixed(2) }));
      applyUser(l);
    },
    push: AvisosCelu.disponible(),
    activar: () => avisos.activar(),
    done: () => {
      inicio?.actualizar();
      if (!soloLugar) setTimeout(guiaInicio, 400);
    },
  });
}

/** Al entrar: el tutorial del inicio (una vez) y, cuando no hay nada más en pantalla, el consejo del modo escritorio. */
function guiaInicio(forzar = false) {
  if (!inicio?.visible) return;
  tourInicio(forzar, () => !!document.querySelector('#inicio .ini-dat, #inicio .ini-sin') && !!document.querySelector('#inicio [data-s="veredicto"]')?.innerHTML, () => showEscritorio($('inicio')));
}

ajustesBtn.addEventListener('click', () => openAjustes(true));

// Avisos al celu: la campanita, a la vista al lado de los ajustes.
const avisos = new AvisosCelu(
  {
    loc: () => state.user,
    elegido: () => localStorage.getItem(LS_LUGAR) !== null,
    locate: locateAsync,
    placeName: async (p) => {
      const r = await fetch(`/api/lugar?lat=${p.lat.toFixed(2)}&lon=${p.lon.toFixed(2)}`);
      const l = ((await r.json()) as { lugar: { nombre: string; provincia: string } | null }).lugar;
      return l ? (l.provincia === 'Ciudad Autónoma de Buenos Aires' ? l.nombre : `${l.nombre}, ${l.provincia}`) : null;
    },
  },
  ajustesBtn,
);
ajustesDlg.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  if (t === ajustesDlg) return openAjustes(false);
  const b = t.closest<HTMLButtonElement>('button[data-aj]');
  const a = b?.dataset.aj;
  if (a === 'close') openAjustes(false);
  if (a === 'modo' && b!.value !== document.documentElement.dataset.modo) setPref('modo', b!.value as 'celu' | 'compu');
  if (a === 'tema' && b!.value !== state.theme) void switchTheme(b!.value as Theme).then(renderAjustes);
  if (a === 'mapaBase' && b!.value !== prefs.mapaBase) setPref('mapaBase', b!.value as BaseId);
  if (a === 'mapaPueblos' && b!.value !== prefs.mapaPueblos) setPref('mapaPueblos', b!.value as Prefs['mapaPueblos']);
  if (a === 'priv') {
    openAjustes(false);
    void abrirEditor();
  }
  if (a === 'bienvenida') {
    openAjustes(false);
    welcome();
  }
  if (a === 'tutorial') {
    openAjustes(false);
    if (inicio?.visible) guiaInicio(true);
    else showTour('mapa', true);
  }
  if (a === 'comentarios') {
    openAjustes(false);
    showComentarios('ajustes');
  }
});
ajustesDlg.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  const k = el.dataset.aj as 'mapaResaltado' | 'refMin' | 'acpRelleno' | 'avisoSimbolos';
  if (el.type === 'checkbox' && k) setPref(k, el.checked);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !ajustesDlg.hidden) openAjustes(false);
});

// ---------- PRIV: acceso privado (se descarga solo si alguien lo abre) ----------
let warningsPoll: { refresh: () => void } | null = null;
async function abrirEditor() {
  const m = await import('./ui/editor.ts');
  await m.openEditor({
    map: () => map,
    alMapa: (listo) => irAlMapa(listo),
    setClickHook: (fn) => (clickHook = fn),
    refresh: () => warningsPoll?.refresh(),
    horariosOficiales: () => {
      const now = Date.now();
      const of = (state.data?.data.features ?? []).filter((f) => f.properties.kind === 'alerta' && !f.properties.manual && !f.properties.pais && notExpired(f, now));
      return groupWarnings(of).flatMap((g) =>
        g.periods
          .filter((p) => p.onset && p.expires && g.level !== 'desconocido')
          .map((p) => ({
            label: `${g.event} · ${g.level} · ${shortWhen(Date.parse(p.onset!), now)} → ${shortWhen(Date.parse(p.expires!), now)}`,
            fenomeno: g.event,
            nivel: g.level as 'amarillo' | 'naranja' | 'rojo',
            desde: p.onset!,
            hasta: p.expires!,
          })),
      );
    },
  });
}
// Entrada directa: nubento.online/#priv
if (location.hash === '#priv' || location.hash === '#editor') void abrirEditor();

// ---------- UI ----------
function momentLabel() {
  if (state.allDays) return 'ningún día';
  if (state.day !== null) return dayOptions(allFeatures(), Date.now()).find((d) => d.t === state.day)?.label.toLowerCase() ?? 'ese día';
  return state.time === null ? 'ahora' : shortWhen(state.time, Date.now()).toLowerCase();
}

function pointInfo(): PointInfo | null {
  const p = state.probe ?? state.user;
  if (!p) return null;
  const all = everyFeature();
  const t = effectiveNow();
  const here = warningsAtPoint(all, p.lon, p.lat);
  void resolvePlace(p);
  return {
    label: state.probe ? 'Punto elegido' : 'Tu ubicación',
    place: state.places.get(placeKey(p)) ?? null,
    isUser: !state.probe,
    now: here.filter((f) => activeAt(f, t)),
    antes: horaMapa === null ? null : { cuando: shortWhen(horaMapa, Date.now()).toLowerCase(), fs: warningsAtPoint(avisos24.en(horaMapa, all), p.lon, p.lat).filter((f) => activeAt(f, horaMapa!)) },
    later: here.filter((f) => f.properties.onset && Date.parse(f.properties.onset) > t),
  };
}

const acpNow = () => allFeatures().filter((f) => f.properties.kind === 'acp' && activeAt(f, Date.now()));
const currentTab = (): PanelTab => state.tab ?? 'inicio';

/** Momentos para las alertas ("Ahora" + cada inicio futuro) con cuántas alertas hay en cada uno. */
function alertTimes() {
  const now = Date.now();
  const alerts = allFeatures().filter((f) => f.properties.kind !== 'acp');
  const opts = timeOptions(alerts, now);
  if (state.time !== null && !opts.some((o) => o.t === state.time)) state.time = null;
  return opts.map((o) => ({ ...o, count: groupWarnings(alerts.filter((f) => activeAt(f, o.t ?? now))).length }));
}

/** Días con alertas ("Hoy jue 17", "Mañana vie 18"…) con cuántas alertas hay en cada uno. */
function alertDays() {
  const now = Date.now();
  const alerts = allFeatures().filter((f) => f.properties.kind !== 'acp');
  const opts = dayOptions(alerts, now);
  if (state.day !== null && !opts.some((o) => o.t === state.day)) state.day = null;
  return opts.map((o) => ({ ...o, t: o.t!, count: groupWarnings(alerts.filter((f) => onDay(f, o.t!, now))).length }));
}

/** Países con fuente de alertas y cuántas siguen en pie en cada uno. */
function alertCountries() {
  const now = Date.now();
  const con = new Set((state.data?.sources ?? []).map((s) => /-(uy|py|br|cl)$/.exec(s.id)?.[1].toUpperCase()));
  if (state.data && state.pais && state.pais !== 'AR' && !con.has(state.pais)) state.pais = null;
  const vivas = everyFeature().filter((f) => f.properties.kind !== 'acp' && notExpired(f, now) && delFenomeno(f));
  return (Object.keys(PAISES) as Pais[])
    .filter((id) => id === 'AR' || con.has(id))
    .map((id) => ({ id, count: groupWarnings(vivas.filter((f) => (f.properties.pais ?? 'AR') === id)).length }));
}

/** Tipos de alerta que hay en el momento y el país elegidos, con cuántas y el nivel más alto de cada uno. */
function alertKinds() {
  const fs = enMomento(countryFeatures()).filter((f) => f.properties.kind !== 'acp');
  const kinds = (Object.keys(FENOMENOS) as Fenomeno[]).map((id) => {
    const xs = fs.filter((f) => fenomenoDe(f.properties.event) === id);
    return { id, count: groupWarnings(xs).length, level: maxLevel(xs) };
  });
  return { total: groupWarnings(fs).length, kinds: kinds.filter((k) => k.count || k.id === 'tormenta' || k.id === state.fenomeno) };
}

/** Cuántas alertas distintas hay entre todos los días (para el botón "Todos los días"). */
function allDaysCount() {
  const now = Date.now();
  return groupWarnings(allFeatures().filter((f) => f.properties.kind !== 'acp' && notExpired(f, now))).length;
}

function renderStatus() {
  const d = state.data;
  statusBtn.className = 'pill';
  if (!d) {
    statusBtn.textContent = state.error ? 'Sin conexión' : 'Cargando avisos…';
    if (state.error) statusBtn.classList.add('err');
    return;
  }
  // El botón habla del SMN; si falla la fuente de un país vecino, se ve en «Fuentes».
  const smn = d.sources.filter((s) => s.id.startsWith('smn-'));
  const anyErr = smn.some((s) => !s.ok) || !!state.error;
  const acp = d.data.features.filter((f) => f.properties.kind === 'acp' && activeAt(f, Date.now()));
  const latest = smn.map((s) => s.lastSuccess).filter(Boolean).sort().at(0) ?? null;
  if (acp.length) {
    statusBtn.classList.add('acp');
    statusBtn.textContent = isMobile() ? 'Hay ACP' : `${new Set(acp.map((f) => f.properties.capId.split('#')[0])).size > 1 ? 'Hay ACP vigentes' : 'ACP vigente'} · SMN`;
  } else {
    statusBtn.textContent = `SMN · ${relativeAgo(latest, Date.now())}`;
  }
  if (anyErr) statusBtn.classList.add('err');
}

function renderThemeBtn() {
  themeBtn.innerHTML =
    state.theme === 'claro'
      ? '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></g></svg>';
}

function render() {
  if (inicio?.visible) {
    // El panel del mapa no se ve: se arma al abrirlo.
    const p = state.probe ?? state.user;
    if (p) void resolvePlace(p);
    return inicio.actualizar();
  }
  renderStatus();
  const tab = currentTab();
  // Los ACP son de ahora: en su pestaña no hay otro momento.
  if (tab === 'acp') {
    state.time = null;
    state.allDays = false;
    state.day = null;
  }
  // Al entrar: todas las alertas de hoy (no solo las de este momento), hasta que se elija otra cosa.
  if (!state.picked && state.time === null && !state.allDays && state.day === null) state.day = dayStartOf(Date.now());
  // Las filas de botones quedan corridas donde estaban.
  const prevChips = new Map([...panelBody.querySelectorAll('.times')].map((n) => [n.getAttribute('aria-label'), n.scrollLeft]));
  const open = new Set(
    [...panelBody.querySelectorAll<HTMLElement>('[data-group]')].filter((c) => c.querySelector('details')?.open).map((c) => c.dataset.group),
  );
  const srcOpen = (panelBody.querySelector('#sources') as HTMLDetailsElement | null)?.open ?? false;
  const visible = visibleFeatures();
  const rioElegido = rios.estacion(state.rio);
  const model = {
    data: state.data,
    error: state.error,
    visible,
    momentLabel: momentLabel(),
    point: pointInfo(),
    selectedKey: state.selectedKey,
    locating: state.locating,
    now: Date.now(),
    extraSources: [capas?.status, capas?.lightningStatus, ...(tab === 'rios' || tab === 'sondeos' ? ((tab === 'rios' ? rios : sondeos).data?.fuentes ?? []).map((f) => ({ ...f, lastAttempt: f.lastSuccess }) as unknown as SourceStatus) : [])].filter((x): x is SourceStatus => !!x),
    showAcp: prefs.mostrarAcp,
    showAlerts: prefs.mostrarAlertas,
    respaldoOn: true,
    acpRel: acpRelations(visible),
    tab,
    acpNow: acpNow(),
    times: alertTimes(),
    time: state.time,
    allDays: state.allDays,
    allDaysCount: allDaysCount(),
    days: alertDays(),
    day: state.day,
    pais: state.pais,
    paises: alertCountries(),
    fenomeno: state.fenomeno,
    fenomenos: alertKinds(),
    riosInicio: tab === 'inicio' ? rioInicio(rios.data, state.probe ?? state.user, Date.now()) : '',
    riosAltos: riosAltos(rios.data),
    sondeosHtml: tab === 'sondeos' ? sondeosHtml() : '',
    riosHtml:
      tab === 'rios'
        ? riosTab({
            data: rios.data,
            error: rios.error,
            now: Date.now(),
            punto: state.probe ?? state.user,
            elegida: rioElegido,
            curva: rioElegido && rioElegido.fuente !== 'DMH' ? rios.curva(rioElegido.id, diasRio(rioElegido)) : null,
            filtro: state.rioFiltro,
            pais: state.rioPais,
            tope: state.rioTope,
            enMapa: prefs.mostrarRios,
            ver: prefs.rioVer,
            viejos: prefs.datosViejos,
            perfil: state.rioPerfil,
            dias: state.rioDias,
            parte: state.rioParte,
            top: state.rioTop,
            nino: ninoModelo(),
          })
        : '',
    inicioHtml: (() => {
      const p = state.probe ?? state.user;
      return p && tab === 'inicio' ? modelsCard.homeHtml(p.lon, p.lat) : '';
    })(),
    puntoHtml: (() => {
      const p = state.probe ?? state.user;
      return p && capas ? capas.readingHtml(p.lon, p.lat) : '';
    })(),
  };
  legends.sync();
  timesNav.innerHTML = state.data ? renderTabs(model) : '';
  panelBody.innerHTML = renderPanel(model);
  for (const c of panelBody.querySelectorAll<HTMLElement>('[data-group]')) if (open.has(c.dataset.group)) c.querySelector('details')!.open = true;
  if (srcOpen) (panelBody.querySelector('#sources') as HTMLDetailsElement).open = true;
  // El «Detalle y fuentes» de la lectura del punto sigue abierto si se lo abrió (la tarjeta se redibuja seguido).
  const more = panelBody.querySelector<HTMLDetailsElement>('.rc-more');
  if (more && capas) more.open = capas.moreOpen;
  for (const n of panelBody.querySelectorAll('.times')) n.scrollLeft = prevChips.get(n.getAttribute('aria-label')) ?? 0;
  refreshMapData();
}

/** Alto en píxeles del panel del celu en cada posición (el mismo que usa el CSS). */
function altoPanel(n: 0 | 1 | 2): number {
  const abajo = parseFloat(getComputedStyle(panel).paddingBottom) || 0;
  return n === 0 ? PANEL_BAJO + abajo : innerHeight * (n === 1 ? 0.46 : 0.78);
}
const PANEL_BAJO = 62;

function setNivel(n: 0 | 1 | 2, rerender = true) {
  state.nivel = n;
  document.documentElement.classList.toggle('sheet-expanded', n > 0);
  document.documentElement.classList.toggle('sheet-full', n === 2);
  handle.setAttribute('aria-expanded', String(n > 0));
  handle.setAttribute('aria-label', n > 0 ? 'Bajar el panel' : 'Subir el panel');
  // Bajado, lo de adentro no se ve: que tampoco se llegue con el teclado o el lector.
  panelBody.inert = isMobile() && n === 0;
  if (rerender) render();
}
const setExpanded = (v: boolean, rerender = true) => setNivel(v ? 2 : 0, rerender);

// eventos (delegados: el panel se re-renderiza)
panelBody.addEventListener('click', (e) => {
  if (modelsCard.click(e.target as HTMLElement)) return;
  const tb = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
  if (tb) {
    state.tab = tb.dataset.tab as PanelTab;
    usoTab();
    panelBody.scrollTop = 0;
    render();
    return;
  }
  const rb = (e.target as HTMLElement).closest<HTMLElement>('[data-rio]');
  if (rb) return abrirRio(rb.dataset.rio || null);
  const sb = (e.target as HTMLElement).closest<HTMLElement>('[data-sond]');
  if (sb) return abrirSondeo(sb.dataset.sond || null);
  if ((e.target as HTMLElement).closest('[data-rio-mas]')) {
    state.rioTope += 60;
    return render();
  }
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
  if (!t) return;
  const action = t.dataset.action;
  if (action === 'locate') locate();
  if (action === 'change-place') welcome(true);
  if (action === 'comentarios') showComentarios(`pestaña ${state.tab ?? 'inicio'}`);
  if (action === 'use-point' && state.probe) {
    const p = state.probe;
    localStorage.setItem(LS_LUGAR, JSON.stringify({ lon: +p.lon.toFixed(2), lat: +p.lat.toFixed(2) }));
    applyUser(p, false);
  }
  if (action === 'clear-point') {
    state.probe = null;
    placeProbe();
    render();
  }
  if (action === 'focus') {
    const key = t.closest<HTMLElement>('[data-group]')?.dataset.group;
    if (key) focusGroup(key);
  }
});
panelBody.addEventListener(
  'toggle',
  (e) => {
    const d = e.target as HTMLElement;
    if (capas && d.classList?.contains('rc-more')) capas.moreOpen = (d as HTMLDetailsElement).open;
  },
  true,
);
panelBody.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  const k = el.dataset.pref as 'mostrarAcp' | 'mostrarAlertas' | 'mostrarRios' | undefined;
  if (k) setPref(k, el.checked);
});
panelBody.addEventListener('click', (e) => {
  const d = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-rv], [data-rviejos], [data-rpf], [data-rdias], [data-rpt], [data-rtop], [data-rnp]')?.dataset;
  if (!d) return;
  if (d.rv) return setPref('rioVer', d.rv);
  if (d.rviejos !== undefined) return setPref('datosViejos', !prefs.datosViejos);
  if (d.rpf) state.rioPerfil = state.rioPerfil === d.rpf ? null : (d.rpf as RioPerfil);
  if (d.rpt) { state.rioParte = d.rpt as ParteRios; state.rioTope = 30; }
  if (d.rtop) { state.rioTop = d.rtop; state.rioTope = 30; }
  if (d.rnp) state.rioPuerto = d.rnp;
  if (d.rdias) state.rioDias = Number(d.rdias) as DiasCurva;
  render();
});
panelBody.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.tchip');
  if (!b) return;
  if (b.dataset.sondT) {
    state.sond.t = b.dataset.sondT;
    return render();
  }
  if (b.dataset.rf || b.dataset.rp !== undefined) {
    if (b.dataset.rf) state.rioFiltro = b.dataset.rf as FiltroRios;
    else state.rioPais = (b.dataset.rp || null) as EstacionRio['pais'] | null;
    state.rioTope = 30;
    return render();
  }
  if (b.dataset.fen !== undefined) {
    state.fenomeno = (b.dataset.fen || null) as Fenomeno | null;
    state.selectedKey = null;
    return render();
  }
  if (b.dataset.pais !== undefined) {
    state.pais = (b.dataset.pais || null) as Pais | null;
    localStorage.setItem('nb.pais', b.dataset.pais);
    state.selectedKey = null;
    render();
    return;
  }
  const v = b.dataset.t ?? '';
  state.picked = true;
  state.allDays = v === 'todos';
  state.day = v.startsWith('dia:') ? Number(v.slice(4)) : null;
  state.time = v && !state.allDays && state.day === null ? Number(v) : null;
  state.selectedKey = null;
  render();
});
// Leer el gráfico de un río con el dedo o el mouse.
for (const ev of ['pointerdown', 'pointermove'] as const)
  panelBody.addEventListener(ev, (e) => {
    const svg = (e.target as Element).closest<SVGSVGElement>('[data-rio-graf]');
    const er = svg && rios.estacion(svg.dataset.rioGraf!);
    const c = er && rios.curva(er.id, diasRio(er)).c;
    if (svg && c) leerEnGrafico(svg, e.clientX, c);
    const ng = (e.target as Element).closest<SVGSVGElement>('[data-nino-graf]');
    if (ng) leerNino(ng, e.clientX, ninoModelo());
    const sk = (e.target as Element).closest<SVGSVGElement>('[data-sk]');
    const q = sk && sondeos.data?.estaciones.find((x) => x.id === state.sond.id);
    const d = q && sondeos.perfil(q.id, q.sondeos.find((s) => s.t === state.sond.t)?.t ?? q.sondeos[0].t).d;
    if (sk && d) sondUi?.leerSkewt(sk, e.clientY, d);
  });
timesNav.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-tab]');
  if (!b) return;
  state.tab = b.dataset.tab as PanelTab;
  usoTab();
  state.selectedKey = null;
  if (state.tab === 'acp') {
    state.time = null;
    state.allDays = false;
    state.day = null;
  }
  if (isMobile() && !state.nivel) setNivel(1, false);
  panelBody.scrollTop = 0;
  render();
});
handle.addEventListener('click', () => setNivel(state.nivel ? 0 : 1));
statusBtn.addEventListener('click', () => {
  // Con un ACP vigente, el botón lleva a verlo; si no, a las fuentes.
  if (statusBtn.classList.contains('acp')) {
    state.tab = 'acp';
    state.time = null;
    state.allDays = false;
    state.day = null;
    panelBody.scrollTop = 0;
    return setNivel(1);
  }
  setExpanded(true);
  const src = document.getElementById('sources') as HTMLDetailsElement | null;
  if (src) {
    src.open = true;
    src.scrollIntoView({ behavior: 'smooth' });
  }
});
themeBtn.addEventListener('click', () => void switchTheme());

// El panel del celu se arrastra desde la manija o las pestañas: acompaña al dedo y queda en la altura más cercana.
let arrastre: { id: number; y: number; h: number; t0: number; ult: number; va: boolean } | null = null;
let recienArrastrado = false;
for (const el of [handle, timesNav]) {
  el.addEventListener('pointerdown', (e) => {
    if (!isMobile() || !e.isPrimary) return;
    recienArrastrado = false;
    arrastre = { id: e.pointerId, y: e.clientY, h: panel.getBoundingClientRect().height, t0: e.timeStamp, ult: e.clientY, va: false };
  });
  // Que el navegador no lo tome como un desplazamiento propio: si no, se come el toque siguiente.
  el.addEventListener('touchmove', (e) => isMobile() && e.cancelable && e.preventDefault(), { passive: false });
  // Soltar después de arrastrar no cuenta como toque.
  el.addEventListener('click', (e) => {
    if (!recienArrastrado) return;
    recienArrastrado = false;
    e.stopImmediatePropagation();
    e.preventDefault();
  }, true);
}
addEventListener('pointermove', (e) => {
  const a = arrastre;
  if (!a || e.pointerId !== a.id) return;
  if (!a.va) {
    if (Math.abs(e.clientY - a.y) < 8) return;
    a.va = true;
    document.documentElement.classList.add('sheet-drag');
  }
  a.ult = e.clientY;
  panel.style.height = `${Math.max(altoPanel(0), Math.min(altoPanel(2), a.h + a.y - e.clientY))}px`;
});
for (const ev of ['pointerup', 'pointercancel'] as const)
  addEventListener(ev, (e) => {
    const a = arrastre;
    if (!a || e.pointerId !== a.id) return;
    arrastre = null;
    if (!a.va) return;
    recienArrastrado = ev === 'pointerup';
    setTimeout(() => (recienArrastrado = false), 80);
    // Queda en la altura más cercana; un gesto breve, aunque sea corto, pasa a la siguiente.
    const dy = a.ult - a.y, h = a.h - dy, breve = e.timeStamp - a.t0 < 350 && Math.abs(dy) > 20;
    let n = ([0, 1, 2] as const).reduce((m, k) => (Math.abs(altoPanel(k) - h) < Math.abs(altoPanel(m) - h) ? k : m));
    if (breve && dy > 0) n = Math.min(n, Math.max(0, state.nivel - 1)) as 0 | 1 | 2;
    if (breve && dy < 0) n = Math.max(n, Math.min(2, state.nivel + 1)) as 0 | 1 | 2;
    document.documentElement.classList.remove('sheet-drag');
    panel.style.height = '';
    setNivel(n);
  });
setNivel(0, false);

// refresco de textos relativos ("hace 2 min") y de "ahora"
setInterval(() => {
  if (!document.hidden) render();
}, 60_000);

// ---------- pantalla de inicio y paso al mapa ----------
let mapaPedido = false;
let capasListas = false;
/** Lo que hay que hacer en el mapa apenas esté listo. */
let pendiente: (() => void) | null = null;
/** Capas que prendió un botón del inicio (y no la persona en el mapa): se apagan al entrar por otro botón. */
/** La capa que se prendió al entrar desde el inicio: al entrar por otro botón se apaga. */
let capaDelInicio: CapaInicio | null = null;
const CAPA: Partial<Record<Destino, CapaInicio>> = { lluvia: 'seguimiento', satelite: 'satelite', rayos: 'rayos', tormentas: 'seguimiento', sinoptica: 'sinoptica' };

/** Con el inicio ya a la vista, baja lo que va a pedir el mapa. No lo arma: eso ocuparía la placa gráfica y pediría datos sin que nadie lo mire. */
function precargarMapa() {
  if (mapaPedido || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  void Promise.all([import('maplibre-gl'), import('./capas/controller.ts'), import('./inicio/mapa-riesgo.ts'), fetch(workerUrl), loadBasemap(state.theme, prefs.mapaResaltado, prefs.mapaBase, prefs.mapaPueblos)]).catch(() => {});
}

function cargarMapa() {
  if (mapaPedido) return;
  mapaPedido = true;
  initMap().catch((e) => {
    state.error = (e as Error).message;
    render();
  });
}

/** Sale de la pantalla de inicio al mapa; con `hacer`, lo que corresponda al botón tocado. */
const usoTab = () => { if (state.tab && state.tab !== 'inicio') uso(state.tab === 'acp' ? 'alertas' : state.tab); };
function irAlMapa(hacer?: () => void) {
  if (inicio?.visible) {
    inicio.mostrar(false);
    // El botón «atrás» del celu vuelve al inicio en vez de cerrar la web.
    history.pushState({ nb: 'mapa' }, '');
  }
  uso('mapa');
  cargarMapa();
  map?.resize();
  render();
  if (capasListas) hacer?.();
  else pendiente = hacer ?? null;
}

function irAlInicio() {
  if ((history.state as { nb?: string } | null)?.nb === 'mapa') return history.back();
  inicio?.mostrar(true);
}
addEventListener('popstate', (e) => {
  const enMapa = (e.state as { nb?: string } | null)?.nb === 'mapa';
  if (enMapa && inicio?.visible) {
    inicio.mostrar(false);
    cargarMapa();
    render();
  } else if (!enMapa && inicio && !inicio.visible) {
    estPendiente = null;
    cerrarEstacion();
    abrirVer(false);
    inicio.mostrar(true);
  }
});
$('ir-inicio').addEventListener('click', irAlInicio);

function abrirDestino(d: Destino, en?: { lon: number; lat: number }) {
  uso(d === 'acp' ? 'alertas' : d === 'tormentas' ? 'lluvia' : d);
  if (d === 'alertas' || d === 'acp' || d === 'rios' || d === 'sondeos') state.tab = d;
  else state.tab = null;
  if (d === 'acp') {
    state.time = null;
    state.allDays = false;
    state.day = null;
  }
  if (d === 'alertas') state.fenomeno = null;
  if (d === 'sondeos') state.sond = { id: null, t: null };
  setNivel(d === 'sondeos' ? 2 : d === 'alertas' || d === 'acp' || d === 'rios' ? 1 : 0, false);
  irAlMapa(() => {
    const p = en ?? state.probe ?? state.user;
    if (p) map.easeTo({ center: [p.lon, p.lat], zoom: d === 'sinoptica' ? 3.4 : d === 'sondeos' ? 4 : d === 'alertas' || d === 'satelite' || d === 'lluvia' ? 5.5 : d === 'estaciones' ? 5.6 : d === 'tormentas' || d === 'rayos' || d === 'rios' ? 6.2 : 7.2, padding: sheetPadding(), duration: 600 });
    const k = CAPA[d];
    if (capaDelInicio && capaDelInicio !== k) capas?.capa(capaDelInicio, false);
    const nuestra = k && (capaDelInicio === k || !capas?.capaPrendida(k)) ? k : null;
    if (k) capas?.capa(k, true);
    capaDelInicio = nuestra;
    if (d === 'alertas' && !prefs.mostrarAlertas) setPref('mostrarAlertas', true);
    if (d === 'estaciones' && !prefs.mostrarEstaciones) setPref('mostrarEstaciones', true);
  });
}

inicio = new Inicio($('inicio'), {
  user: () => state.user,
  otro: () => state.probe,
  nombre: (p) => state.places.get(placeKey(p)) ?? null,
  avisos: () => state.data,
  modelos: modelsCard,
  rio: (p) => rioInicio(rios.data, p, Date.now()),
  abrir: abrirDestino,
  abrirEstacion: (e) =>
    irAlMapa(() => {
      if (!prefs.mostrarEstaciones) setPref('mostrarEstaciones', true);
      map.jumpTo({ center: [e.lon, e.lat], zoom: 8.5 });
      abrirEstacion(e);
    }),
  abrirTop: (f) =>
    irAlMapa(() => {
      if (!prefs.mostrarEstaciones) setPref('mostrarEstaciones', true);
      map.jumpTo({ center: [f.lon, f.lat], zoom: 8.5 });
      estPendiente = f.id;
      abrirPendiente();
    }),
  abrirPeligro: (q, en) =>
    irAlMapa(() => {
      capas?.peligroDesdeInicio(q);
      const p = en ?? state.probe ?? state.user;
      if (p) map.easeTo({ center: [p.lon, p.lat], zoom: en ? 7 : 5.2, padding: sheetPadding(), duration: 600 });
    }),
  abrirRio: (id) => irAlMapa(() => abrirRio(id)),
  ubicar: locateAsync,
  buscar: verLugar,
  mirar: mirarLugar,
  campana: () => avisos.open(true),
  campanaPrendida: () => avisos.prendidos,
  ajustes: () => openAjustes(true),
  comentar: () => showComentarios('pantalla de inicio'),
  comunidad: () => comunidad?.abrir(),
  tresD: (modo, p, hacia) => void abrir3D({ modo, lon: p.lon, lat: p.lat, hacia }),
});
/** El cielo en 3D: se baja recién al abrirlo. */
async function abrir3D(a: Omit<import('./tresd/tresd.ts').Abrir, 'yo'>) {
  if (!(await conCuenta('tresd'))) return;
  uso('tresd');
  try {
    (await import('./tresd/tresd.ts')).abrirTresD({ ...a, yo: state.user });
  } catch (e) {
    console.warn('No se pudo abrir el 3D', e);
  }
}
document.addEventListener('nb-3d', (e) => void abrir3D((e as CustomEvent).detail));

// ---------- comunidad ----------
/** La cuenta y, si está prendida, la comunidad (chat y gente en el mapa): se baja recién cuando el servidor dice que está prendida. */
let comunidad: import('./comunidad/comunidad.ts').Comunidad | null = null;
void fetch('/api/comunidad/estado')
  .then(async (r) => {
    const e = (await r.json()) as import('../shared/comunidad.ts').EstadoComunidad;
    if (!r.ok || !e.prendida) return;
    const { Comunidad } = await import('./comunidad/comunidad.ts');
    const pintar = () => comunidad && inicio?.comunidad(comunidad.yo ? { nombre: comunidad.yo.nombre, sinLeer: comunidad.sinLeer, enVivo: comunidad.enVivo } : null, comunidad.social);
    comunidad = new Comunidad({ user: () => state.user, verEn: (p) => irAlMapa(() => map.easeTo({ center: [p.lon, p.lat], zoom: Math.max(map.getZoom(), 11), duration: 600 })), cambio: pintar }, e);
    pintar();
    ponerRegistro((f) => comunidad!.pedir(f));
    if (mapReady) comunidad.enMapa(map, ml);
  })
  .catch(() => {});

// ---------- arranque ----------
renderThemeBtn();
// Un link compartido, el acceso privado o «Ver en el mapa» de una notificación abren el mapa; si no, siempre el inicio.
const directo = !!parseLink(location.hash) || ['#priv', '#editor', '#mapa'].includes(location.hash);
if (location.hash === '#mapa') history.replaceState(null, '', location.pathname + location.search);
if (directo) irAlMapa();
else {
  if ((history.state as { nb?: string } | null)?.nb === 'mapa') history.replaceState(null, '');
  uso('ahora');
  inicio.mostrar(true);
  setTimeout(precargarMapa, 3000);
}
contarVisitas();
navigator.serviceWorker?.addEventListener('message', (e) => {
  if ((e.data as { nb?: string } | null)?.nb === 'mapa') irAlMapa();
  else if ((e.data as { nb?: string } | null)?.nb === 'inicio' && !inicio?.visible) irAlInicio();
});
// Primera vez: bienvenida corta (qué es, dónde estás, avisos). Después, el recorrido del inicio; el del mapa sale al abrirlo.
showAviso(() => {
  if (!localStorage.getItem(LS_BIENVENIDA)) welcome();
  else setTimeout(guiaInicio, 600);
});
// Tu lugar de la última vez: el elegido de la lista o, si se usó el GPS, dónde estabas (y se actualiza solo si ya hay permiso).
try {
  const l = JSON.parse(localStorage.getItem(LS_LUGAR) ?? 'null');
  const elegido = l && Number.isFinite(l.lon) && Number.isFinite(l.lat);
  const p = elegido ? l : readSavedLoc();
  if (p) applyUser(p, false);
  if (!elegido && p) void navigator.permissions?.query({ name: 'geolocation' }).then((r) => r.state === 'granted' && locate()).catch(() => {});
} catch {
  /* nada guardado */
}
warningsPoll = pollWarnings(
  (d) => {
    state.data = d;
    state.error = null;
    document.documentElement.classList.remove('cargando');
    render();
  },
  (e) => {
    state.error = e.message;
    document.documentElement.classList.remove('cargando');
    render();
  },
);
