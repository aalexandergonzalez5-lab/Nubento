/**
 * Ajustes generales (no de las capas): cómo se arma la pantalla (celular o computadora), tema, animaciones y
 * resaltado del mapa. Se guardan solo en este navegador. Celular o computadora se detecta solo y se
 * cambia acá.
 */
import { esc } from './panel.ts';
import { BASEMAPS, resolveBase, type BaseId, type Pueblos, type Theme } from '../map/basemaps.ts';
import { optCol, optRow } from './info.ts';

export type Modo = 'celu' | 'compu';

export interface Prefs {
  /** null: todavía no eligió (se decide por el ancho de la pantalla). */
  modo: Modo | null;
  animaciones: boolean;
  /** Provincias, capitales y ciudades resaltadas en el mapa base. */
  mapaResaltado: boolean;
  /** Mapa de fondo ('auto': claro u oscuro según el tema). */
  mapaBase: BaseId;
  /** Cuántas localidades se nombran en el mapa. */
  mapaPueblos: Pueblos;
  /** Referencias del mapa minimizadas (solo la barra de colores). En el celular arrancan así: abiertas tapan medio mapa. */
  refMin: boolean;
  /** Dibujar en el mapa los ACP y las alertas (interruptores del panel; la lista siempre se ve). */
  mostrarAcp: boolean;
  mostrarAlertas: boolean;
  /** Estaciones de río en el mapa (en la pestaña Ríos se ven siempre). */
  mostrarRios: boolean;
  /** Estaciones meteorológicas en el mapa (botón del termómetro). */
  mostrarEstaciones: boolean;
  /** Qué valor muestran (id de src/estaciones/ver.ts) y el filtro ('>=60', '<=0' o '' = todas). */
  estVer: string;
  estCorte: string;
  /** Pintar el mapa entre estaciones. */
  estColor: boolean;
  /** Mostrar también estaciones y ríos sin mediciones recientes. No se guarda: siempre arranca apagado. */
  datosViejos: boolean;
  /** Qué muestran los ríos (id de src/rios/ver.ts). */
  rioVer: string;
  /** ACP con relleno de color (apagado: solo el borde, para ver la lluvia debajo). */
  acpRelleno: boolean;
  /** Símbolos (tormenta, lluvia, viento…) sobre las zonas con aviso. */
  avisoSimbolos: boolean;
}

const KEY = 'nb.prefs';
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function loadPrefs(): Prefs {
  const d: Prefs = { modo: null, animaciones: !reducedMotion(), mapaResaltado: true, mapaBase: 'auto', mapaPueblos: 'normal', refMin: suggestedModo() === 'celu', mostrarAcp: true, mostrarAlertas: false, mostrarRios: false, mostrarEstaciones: false, estVer: 'temp', estCorte: '', estColor: true, datosViejos: false, rioVer: 'estado', acpRelleno: false, avisoSimbolos: false };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      modo: v.modo === 'celu' || v.modo === 'compu' ? v.modo : null,
      animaciones: typeof v.animaciones === 'boolean' ? v.animaciones : d.animaciones,
      mapaResaltado: typeof v.mapaResaltado === 'boolean' ? v.mapaResaltado : true,
      mapaBase: v.mapaBase === 'auto' || v.mapaBase in BASEMAPS ? v.mapaBase : 'auto',
      mapaPueblos: v.mapaPueblos === 'pocos' || v.mapaPueblos === 'muchos' ? v.mapaPueblos : 'normal',
      refMin: typeof v.refMin === 'boolean' ? v.refMin : d.refMin,
      // Lo que se prendió en el mapa no se guarda: se entra siempre liviano, con los ACP (lo urgente).
      mostrarAcp: d.mostrarAcp,
      mostrarAlertas: d.mostrarAlertas,
      mostrarRios: d.mostrarRios,
      mostrarEstaciones: d.mostrarEstaciones,
      estVer: typeof v.estVer === 'string' ? v.estVer : 'temp',
      estCorte: d.estCorte,
      estColor: v.estColor !== false,
      datosViejos: d.datosViejos,
      rioVer: d.rioVer,
      acpRelleno: v.acpRelleno === true,
      avisoSimbolos: v.avisoSimbolos === true,
    };
  } catch {
    return d;
  }
}

export const savePrefs = (p: Prefs) => localStorage.setItem(KEY, JSON.stringify(p));

/** Lo que conviene para esta pantalla si el usuario todavía no eligió. */
export const suggestedModo = (): Modo => (matchMedia('(min-width: 800px) and (hover: hover)').matches || innerWidth >= 1000 ? 'compu' : 'celu');

export function applyPrefs(p: Prefs) {
  const root = document.documentElement;
  root.dataset.modo = p.modo ?? suggestedModo();
  root.classList.toggle('no-anim', !p.animaciones);
  root.classList.toggle('ref-min', p.refMin);
}

/** Los mapas de fondo, con una muestra de sus colores. */
function fondos(p: Prefs, theme: Theme): string {
  const card = (id: BaseId, name: string, sw3: [string, string, string]) =>
    `<button type="button" class="bmap" data-aj="mapaBase" value="${id}" aria-pressed="${p.mapaBase === id}">
      <span class="bm-sw" style="background:linear-gradient(135deg,${sw3[0]} 0 55%,${sw3[1]} 55% 78%,${sw3[2]} 78%)"></span>${esc(name)}</button>`;
  const auto = card('auto', 'Según el tema', BASEMAPS[theme === 'oscuro' ? 'dark' : 'positron'].swatch);
  return `<div class="bmaps" role="group" aria-label="Mapa de fondo">${auto}${Object.entries(BASEMAPS).map(([id, b]) => card(id as BaseId, b.name, b.swatch)).join('')}</div>`;
}

/** Botón del mapa: solo elegir el fondo, con el mapa a la vista para ver cómo queda. */
export function fondoView(p: Prefs, theme: Theme): string {
  return `
    <div class="sheet" role="document">
      <div class="sheet-head"><h2>Mapa de fondo</h2><button type="button" class="link" data-aj="close">Listo</button></div>
      ${fondos(p, theme)}
      <p class="muted small bm-ay">${esc(BASEMAPS[resolveBase(theme, p.mapaBase)].help)}</p>
    </div>`;
}

/** Contenido del diálogo de Ajustes. */
export function ajustesView(p: Prefs, theme: Theme): string {
  const modo = p.modo ?? suggestedModo();
  const seg = (name: string, items: [string, string][], cur: string) =>
    `<div class="seg" role="group">${items
      .map(([v, l]) => `<button type="button" data-aj="${name}" value="${v}" aria-pressed="${cur === v}">${esc(l)}</button>`)
      .join('')}</div>`;
  const sw = (name: keyof Prefs, label: string, help: string) =>
    optRow(`a-${name}`, label, help, `<input type="checkbox" class="switch" data-aj="${name}" ${p[name] ? 'checked' : ''}>`, 'label');
  const baseHelp = `<p><strong>Según el tema:</strong> Claro u Oscuro, el mismo que la app.</p>${Object.values(BASEMAPS)
    .map((b) => `<p><strong>${esc(b.name)}:</strong> ${esc(b.help)}</p>`)
    .join('')}<p class="muted">Calles y nombres: OpenFreeMap, con datos de OpenStreetMap. Altura del terreno: Terrain Tiles (USGS y NOAA). Foto: EOxCloudless 2016, de EOX.</p>`;
  return `
    <div class="sheet" role="document">
      <div class="sheet-head"><h2>Ajustes</h2><button type="button" class="link" data-aj="close">Cerrar</button></div>
      <h3 class="sec">Pantalla</h3>
      ${optCol('a-modo', 'Diseño', 'Celular: mapa completo y panel deslizable. Computadora: panel al costado.', seg('modo', [['celu', 'Celular'], ['compu', 'Computadora']], modo))}
      ${optCol('a-tema', 'Tema', '', seg('tema', [['claro', 'Claro'], ['oscuro', 'Oscuro']], theme))}
      ${sw('animaciones', 'Animaciones', 'Logo animado, transiciones y el destello de los rayos nuevos. Apagalo si tu celular va lento o te molesta el movimiento.')}
      ${sw('refMin', 'Referencias chicas', 'Muestra solo la barra de colores de la lluvia; tocándola se despliega.')}
      <h3 class="sec">Mapa</h3>
      ${optCol('a-base', 'Fondo', baseHelp, `${fondos(p, theme)}<span class="muted small">Se ve: ${esc(BASEMAPS[resolveBase(theme, p.mapaBase)].name)}</span>`)}
      ${sw('mapaResaltado', 'Resaltar límites y ciudades', 'Límites de provincias y departamentos más marcados, ciudades en negrita y pueblos con su punto. Apagado: el mapa de fondo original.')}
      ${p.mapaResaltado ? optCol('a-pueblos', 'Localidades', 'Pocas: solo ciudades (y pueblos de muy cerca). Normal: también los pueblos. Muchas: hasta los parajes chicos, al acercarse.', seg('mapaPueblos', [['pocos', 'Pocas'], ['normal', 'Normal'], ['muchos', 'Muchas']], p.mapaPueblos)) : ''}
      <h3 class="sec">Avisos del SMN</h3>
      ${sw('avisoSimbolos', 'Símbolos en las alertas', 'Dibuja sobre cada zona con aviso un círculo con lo que se espera: tormenta, lluvia, granizo, viento… Apagado: solo el borde y el color.')}
      ${sw('acpRelleno', 'Relleno en los ACP', 'Pinta el interior de los avisos a muy corto plazo. Apagado: solo el borde, para ver la lluvia debajo.')}
      <h3 class="sec">Más</h3>
      <div class="aj-btns">
        <button type="button" class="chipbtn" data-aj="tutorial">Ver el tutorial</button>
        <button type="button" class="chipbtn" data-aj="bienvenida">Pantalla de bienvenida</button>
        <button type="button" class="chipbtn" data-aj="comentarios">💬 Mandar un comentario</button>
        <button type="button" class="chipbtn priv-btn" data-aj="priv">PRIV <span class="muted">· acceso privado</span></button>
      </div>
      <p class="muted small">Todo se guarda solo en este navegador.</p>
    </div>`;
}
