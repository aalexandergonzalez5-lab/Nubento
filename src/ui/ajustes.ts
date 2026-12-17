/**
 * Ajustes generales (no del radar): cómo se arma la pantalla (celular o computadora), tema, animaciones y
 * resaltado del mapa. Se guardan solo en este navegador. La primera visita muestra una bienvenida que
 * pregunta celular o computadora; después se cambia desde Ajustes.
 */
import { esc } from './panel.ts';
import { markSvg } from './marca.ts';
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
  /** Referencias del mapa minimizadas (solo la barra de colores). */
  refMin: boolean;
  /** Dibujar en el mapa los ACP y las alertas (interruptores del panel; la lista siempre se ve). */
  mostrarAcp: boolean;
  mostrarAlertas: boolean;
  /** ACP con relleno de color (apagado: solo el borde, para ver el radar debajo). */
  acpRelleno: boolean;
  /** Zonas que se cargaron a mano en PRIV copiando el mapa oficial del SMN (no están en sus datos abiertos). */
  mostrarManuales: boolean;
  /** Si la última emisión del SMN publicó un grupo con los datos de otro, completar con la anterior (marcadas con ↺). */
  usarRespaldo: boolean;
}

const KEY = 'nb.prefs';
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function loadPrefs(): Prefs {
  const d: Prefs = { modo: null, animaciones: !reducedMotion(), mapaResaltado: true, mapaBase: 'auto', mapaPueblos: 'normal', refMin: false, mostrarAcp: true, mostrarAlertas: false, acpRelleno: false, mostrarManuales: true, usarRespaldo: true };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      modo: v.modo === 'celu' || v.modo === 'compu' ? v.modo : null,
      animaciones: typeof v.animaciones === 'boolean' ? v.animaciones : d.animaciones,
      mapaResaltado: typeof v.mapaResaltado === 'boolean' ? v.mapaResaltado : true,
      mapaBase: v.mapaBase === 'auto' || v.mapaBase in BASEMAPS ? v.mapaBase : 'auto',
      mapaPueblos: v.mapaPueblos === 'pocos' || v.mapaPueblos === 'muchos' ? v.mapaPueblos : 'normal',
      refMin: Boolean(v.refMin),
      mostrarAcp: v.mostrarAcp !== false,
      // Arranca solo con los ACP (lo urgente); las alertas se suman con un toque.
      mostrarAlertas: v.mostrarAlertas === true,
      acpRelleno: v.acpRelleno === true,
      mostrarManuales: v.mostrarManuales !== false,
      usarRespaldo: v.usarRespaldo !== false,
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

const PHONE = `<svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10.5 18.5h3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
const DESKTOP = `<svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><rect x="2.5" y="4" width="19" height="12.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M9 20.5h6M12 16.5v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;

/** Pantalla de bienvenida de la primera visita. Llama a `done` con la elección. */
export function showWelcome(host: HTMLElement, done: (m: Modo) => void) {
  const sug = suggestedModo();
  const card = (m: Modo, icon: string, title: string, text: string) => `
    <button type="button" class="wcard" data-modo="${m}" ${m === sug ? 'data-sug' : ''}>
      ${icon}<span><strong>${title}</strong>${m === sug ? ' <em>recomendado</em>' : ''}<br><span class="muted">${text}</span></span>
    </button>`;
  host.innerHTML = `
    <div class="welcome-in">
      <div class="wlogo">${markSvg('intro')}</div>
      <h1>Nubento</h1>
      <p class="wtag">Radar, alertas y avisos del SMN en un mapa rápido.</p>
      <h2 id="wq">¿Desde dónde lo estás usando?</h2>
      <div class="wcards" role="group" aria-labelledby="wq">
        ${card('celu', PHONE, 'Celular', 'Mapa a pantalla completa y panel que se desliza desde abajo.')}
        ${card('compu', DESKTOP, 'Computadora', 'Mapa grande con el panel de avisos al costado.')}
      </div>
      <p class="muted small">Lo podés cambiar cuando quieras en Ajustes.</p>
    </div>`;
  host.hidden = false;
  host.querySelector<HTMLElement>('[data-sug]')?.focus();
  host.addEventListener('click', function onClick(e) {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-modo]');
    if (!b) return;
    host.removeEventListener('click', onClick);
    host.classList.add('bye');
    // Se espera la salida animada (sin animaciones, se cierra enseguida).
    setTimeout(() => (host.hidden = true), document.documentElement.classList.contains('no-anim') ? 0 : 380);
    done(b.dataset.modo as Modo);
  });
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
  const shown = resolveBase(theme, p.mapaBase);
  const card = (id: BaseId, name: string, sw3: [string, string, string]) =>
    `<button type="button" class="bmap" data-aj="mapaBase" value="${id}" aria-pressed="${p.mapaBase === id}">
      <span class="bm-sw" style="background:linear-gradient(135deg,${sw3[0]} 0 55%,${sw3[1]} 55% 78%,${sw3[2]} 78%)"></span>${esc(name)}</button>`;
  const autoSw = BASEMAPS[theme === 'oscuro' ? 'dark' : 'positron'].swatch;
  const bases = [card('auto', 'Según el tema', autoSw), ...Object.entries(BASEMAPS).map(([id, b]) => card(id as BaseId, b.name, b.swatch))].join('');
  const baseHelp = `<p><strong>Según el tema:</strong> Claro u Oscuro, el mismo que la app.</p>${Object.values(BASEMAPS)
    .map((b) => `<p><strong>${esc(b.name)}:</strong> ${esc(b.help)}</p>`)
    .join('')}<p class="muted">Todos son de OpenFreeMap, con datos de OpenStreetMap.</p>`;
  return `
    <div class="sheet" role="document">
      <div class="sheet-head"><h2>Ajustes</h2><button type="button" class="link" data-aj="close">Cerrar</button></div>
      <h3 class="sec">Pantalla</h3>
      ${optCol('a-modo', 'Diseño', 'Celular: mapa completo y panel deslizable. Computadora: panel al costado.', seg('modo', [['celu', 'Celular'], ['compu', 'Computadora']], modo))}
      ${optCol('a-tema', 'Tema', '', seg('tema', [['claro', 'Claro'], ['oscuro', 'Oscuro']], theme))}
      ${sw('animaciones', 'Animaciones', 'Logo animado, transiciones y el destello de los rayos nuevos. Apagalo si tu celular va lento o te molesta el movimiento.')}
      ${sw('refMin', 'Referencias chicas', 'Muestra solo la barra de colores del radar; tocándola se despliega.')}
      <h3 class="sec">Mapa</h3>
      ${optCol('a-base', 'Fondo', baseHelp, `<div class="bmaps" role="group" aria-label="Mapa de fondo">${bases}</div><span class="muted small">Se ve: ${esc(BASEMAPS[shown].name)}</span>`)}
      ${sw('mapaResaltado', 'Resaltar límites y ciudades', 'Límites de provincias y departamentos más marcados, ciudades en negrita y pueblos con su punto. Apagado: el mapa de fondo original.')}
      ${p.mapaResaltado ? optCol('a-pueblos', 'Localidades', 'Pocas: solo ciudades (y pueblos de muy cerca). Normal: también los pueblos. Muchas: hasta los parajes chicos, al acercarse.', seg('mapaPueblos', [['pocos', 'Pocas'], ['normal', 'Normal'], ['muchos', 'Muchas']], p.mapaPueblos)) : ''}
      <h3 class="sec">Avisos del SMN</h3>
      ${sw('acpRelleno', 'Relleno en los ACP', 'Pinta el interior de los avisos a muy corto plazo. Apagado: solo el borde, para ver el radar debajo.')}
      ${sw('mostrarManuales', 'Zonas cargadas a mano ✎', 'El mapa oficial del SMN a veces muestra zonas que no publica en sus datos abiertos; Nubento las copia a mano y las marca con ✎. Apagado: solo lo que publica el SMN.')}
      ${sw('usarRespaldo', 'Completar con la anterior ↺', 'A veces el SMN publica un grupo de alertas con los datos de otro y faltan zonas (pasó en Cuyo). Encendido: se completan con su emisión anterior y se marcan con ↺.')}
      <h3 class="sec">Más</h3>
      <div class="aj-btns">
        <button type="button" class="chipbtn" data-aj="bienvenida">Pantalla de bienvenida</button>
        <button type="button" class="chipbtn priv-btn" data-aj="priv">PRIV <span class="muted">· acceso privado</span></button>
      </div>
      <p class="muted small">Todo se guarda solo en este navegador.</p>
    </div>`;
}
