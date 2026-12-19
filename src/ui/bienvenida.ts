/**
 * Bienvenida (la primera vez que se entra, o desde Ajustes): qué es Nubento en dos líneas, dónde estás (ubicación del
 * celu o escribiendo tu localidad) y si querés los avisos al celu. Tres pasos cortos; se puede saltear.
 */
import { markSvg } from './marca.ts';
import { esc } from './panel.ts';

export interface Lugar {
  nombre: string;
  provincia: string;
  lat: number;
  lon: number;
}

export interface BienvenidaCtx {
  /** Pide la ubicación del celu (GPS); responde con el punto o null. */
  locate(): Promise<{ lon: number; lat: number } | null>;
  /** Fija tu lugar (elegido de la lista). */
  setPlace(l: Lugar): void;
  /** Si se pueden prender los avisos acá. */
  push: 'si' | 'no' | 'instalar';
  /** Prende los avisos; null si salió bien o el error. */
  activar(): Promise<string | null>;
  /** Terminó (se cierra la pantalla). */
  done(): void;
  /** Solo elegir el lugar (botón «Cambiar» del panel): sin los otros pasos, se cierra al elegir. */
  soloLugar?: boolean;
  /** Mirar otro lugar (la lupa de arriba): se elige una localidad para chusmear, sin cambiar tu ubicación. */
  ver?: (l: Lugar) => void;
}

export const LS_BIENVENIDA = 'nb.bienvenida';

const PIN = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="10" r="2.6" fill="currentColor"/></svg>';
const BELL = '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.6 2H4.4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

export function showBienvenida(host: HTMLElement, ctx: BienvenidaCtx) {
  const ver = ctx.ver ?? null;
  const solo = !!ctx.soloLugar || !!ver;
  let step = solo ? 1 : 0;
  let place: string | null = null;
  let msg = '';
  let busy = false;
  let results: Lugar[] = [];
  let q = '';
  let timer: ReturnType<typeof setTimeout> | null = null;

  const dots = () => solo ? '' : `<div class="wdots" aria-hidden="true">${[0, 1, 2].map((i) => `<i${i === step ? ' class="on"' : ''}></i>`).join('')}</div>`;

  const found = () =>
    `<ul class="wres" role="listbox">${results
      .map((l, i) => `<li><button type="button" data-w="pick" data-i="${i}">${esc(l.nombre)}<span>${esc(l.provincia)}</span></button></li>`)
      .join('')}</ul>${msg ? `<p class="wmsg">${esc(msg)}</p>` : ''}`;

  const view = () => {
    if (step === 0)
      return `
      <div class="wlogo">${markSvg('intro')}</div>
      <h1>Nubento</h1>
      <p class="wlead">Tormentas, radar, rayos y alertas del SMN de tu zona, en vivo.</p>
      <p class="wsub">Y te avisa al celu cuando se acerca una tormenta, caen rayos cerca o hay alerta donde estás.</p>
      <button type="button" class="wbtn" data-w="next">Empezar</button>
      ${dots()}`;
    if (step === 1)
      return `
      <h2>${ver ? 'Ver otro lugar' : solo ? 'Cambiar ubicación' : '¿Dónde estás?'}</h2>
      <p class="wsub">${
        ver
          ? 'Buscá cualquier localidad para ver su radar, alertas y potencial de tormentas. Tu ubicación y tus avisos no cambian.'
          : solo
            ? 'Elegí tu localidad o usá la ubicación del celu. Para un lugar exacto, tocá el mapa y «Usar como mi ubicación».'
            : 'Para mostrarte lo de tu zona y saber qué avisarte.'
      }</p>
      ${
        ver
          ? ''
          : `<button type="button" class="wbtn" data-w="gps" ${busy ? 'disabled' : ''}>${PIN}${busy ? 'Buscando…' : 'Usar mi ubicación'}</button>
      <div class="wor"><span>o escribí tu localidad</span></div>`
      }
      <input class="wq" type="search" placeholder="Ej.: Rosario, Tandil, Villa Carlos Paz" value="${esc(q)}" autocomplete="off" aria-label="${ver ? 'Localidad' : 'Tu localidad'}">
      <div class="wsr">${found()}</div>
      <p class="wsmall">${ver ? 'También podés tocar cualquier punto del mapa.' : 'Tu ubicación se usa redondeada a ~1 km y solo en el servidor de Nubento.'} Lo que escribís se busca en el servidor de Nubento.</p>
      <button type="button" class="wlink" data-w="skip">${solo ? 'Cancelar' : 'Ahora no'}</button>
      ${dots()}`;
    const canPush = ctx.push === 'si';
    return `
      <div class="wbell">${BELL}</div>
      <h2>¿Te avisamos al celu?</h2>
      ${place ? `<p class="wsub">Para <strong>${esc(place)}</strong>:</p>` : ''}
      <ul class="wlist">
        <li><b>Alertas y avisos a corto plazo del SMN</b> de tu zona, y cuando se actualizan.</li>
        <li><b>Tormentas que se acercan</b>: hacia dónde van, a qué velocidad y si tienen señales de granizo o ráfagas.</li>
        <li><b>Rayos a menos de 16 km</b>, y cuándo es seguro volver a salir.</li>
        <li><b>A la mañana</b>, el potencial de tormentas del día (solo si hay).</li>
      </ul>
      ${
        canPush
          ? `<button type="button" class="wbtn" data-w="push" ${busy ? 'disabled' : ''}>${busy ? 'Activando…' : 'Sí, activar avisos'}</button>`
          : ctx.push === 'instalar'
            ? `<p class="wmsg">En iPhone primero agregá Nubento a la pantalla de inicio (Compartir → «Agregar a inicio») y abrila desde ahí: ahí vas a poder activar los avisos con la campanita.</p>`
            : `<p class="wmsg">Este navegador no permite notificaciones. Probá con Chrome, Edge, Firefox o Safari actualizados.</p>`
      }
      ${msg ? `<p class="wmsg">${esc(msg)}</p>` : ''}
      <button type="button" class="wlink" data-w="end">${canPush ? 'No, gracias' : 'Seguir'}</button>
      <p class="wsmall">Lo podés cambiar cuando quieras con la campanita de arriba.</p>
      ${dots()}`;
  };

  const paint = () => {
    host.innerHTML = `<div class="welcome-in wb">${view()}</div>`;
  };
  /** Solo la lista de resultados: el campo de texto no se toca (así no se cierra el teclado del celu). */
  const paintFound = () => {
    const el = host.querySelector('.wsr');
    if (el) el.innerHTML = found();
  };

  const close = () => {
    if (!solo) localStorage.setItem(LS_BIENVENIDA, '1');
    host.removeEventListener('click', clickH);
    host.removeEventListener('input', onInput);
    host.classList.add('bye');
    setTimeout(() => {
      host.hidden = true;
      host.classList.remove('bye');
    }, document.documentElement.classList.contains('no-anim') ? 0 : 380);
    ctx.done();
  };

  const search = async () => {
    if (q.trim().length < 2) {
      results = [];
      msg = '';
      return paintFound();
    }
    try {
      const r = await fetch(`/api/buscar?q=${encodeURIComponent(q.trim())}`);
      results = ((await r.json()) as { lugares: Lugar[] }).lugares ?? [];
      msg = results.length ? '' : 'No encontramos esa localidad. Probá con otro nombre.';
    } catch {
      msg = 'No se pudo buscar ahora. Probá con «Usar mi ubicación».';
    }
    if (step === 1) paintFound();
  };

  async function onClick(e: Event) {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-w]');
    if (!b || busy) return;
    const a = b.dataset.w;
    msg = '';
    if (a === 'next') step = 1;
    if (a === 'skip') {
      if (solo) return close();
      step = 2;
    }
    if (a === 'end') return close();
    if (a === 'pick') {
      const l = results[Number(b.dataset.i)];
      if (l && ver) {
        ver(l);
        return close();
      }
      if (l) {
        ctx.setPlace(l);
        place = `${l.nombre}, ${l.provincia}`;
        if (solo) return close();
        step = 2;
      }
    }
    if (a === 'gps') {
      busy = true;
      paint();
      const p = await ctx.locate();
      busy = false;
      if (p) {
        place = 'tu ubicación';
        if (solo) return close();
        step = 2;
      } else msg = 'No pudimos obtener tu ubicación. Escribí tu localidad.';
    }
    if (a === 'push') {
      busy = true;
      paint();
      const err = await ctx.activar();
      busy = false;
      if (!err) return close();
      msg = err;
    }
    paint();
  }

  function onInput(e: Event) {
    const t = e.target as HTMLInputElement;
    if (!t.classList.contains('wq')) return;
    q = t.value;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void search(), 220);
  }

  const clickH = (e: Event) => void onClick(e);
  host.addEventListener('click', clickH);
  host.addEventListener('input', onInput);
  paint();
  host.hidden = false;
  host.querySelector<HTMLElement>(ver ? '.wq' : '[data-w="next"]')?.focus();
}

/** Cambia la clave cuando cambia el cartel: así todos lo ven de nuevo una vez. */
export const LS_AVISO = 'nb.aviso2';

const AVISO_PAGES = [
  `<h2>🧪 Nubento está en beta</h2>
   <p class="wsub">Esta es una versión <b>muy temprana</b>: la estamos armando y mejorando todos los días. Puede haber errores, cosas que tarden en cargar o datos que falten.</p>
   <ul class="wlist">
     <li><b>Si algo anda mal, contanos.</b> Abajo de todo en <b>Inicio</b> (y en Ajustes) está la <b>caja de comentarios 💬</b> para reportar errores y mandar ideas: cada mensaje se lee.</li>
     <li>Cada vez que entres puede haber algo nuevo. Si algo se ve raro, cerrá y volvé a abrir la página.</li>
   </ul>`,
  `<h2>⚠️ Aviso importante</h2>
   <ul class="wlist">
     <li>Nubento es una plataforma de <b>información y seguimiento meteorológico</b>. Los datos y estimaciones pueden tener incertidumbres, retrasos o imprecisiones, por ejemplo si falta información de las fuentes.</li>
     <li>Los pronósticos <b>no son certezas</b>, y las estimaciones del radar o de los modelos no reemplazan mediciones directas. La meteorología es <b>probabilística</b>.</li>
     <li>Nubento <b>no reemplaza las alertas ni los comunicados oficiales del SMN</b>. Para decisiones de seguridad, consultá siempre las fuentes oficiales.</li>
   </ul>`,
  `<h2>🚀 Lo que se viene</h2>
   <ul class="wlist wsmallist">
     <li><b>Alertas más confiables</b>: que lleguen bien y a tiempo. Es lo más importante.</li>
     <li><b>Mini outlooks</b>: el riesgo de tormentas severas de un vistazo.</li>
     <li><b>Seguimiento por satélite mucho mejor</b>, para las zonas sin radar.</li>
     <li><b>Cazador de tormentas + Nubento IA</b>: rutas para posicionarte e interceptar la tormenta, y una IA a la que le preguntás de todo («¿qué ropa me pongo?», «¿qué parámetros severos hay en mi zona?»).</li>
     <li><b>Tormentas en 3D</b>, para ver su estructura y altura.</li>
     <li><b>Avisos de estaciones cerca tuyo</b>: ráfagas descendentes intensas y caídas bruscas de presión.</li>
     <li><b>Ríos, crecidas y sudestada</b>.</li>
     <li><b>Uruguay, Paraguay, Brasil y Chile</b>: sus alertas oficiales y sus estaciones.</li>
   </ul>`,
];

/** Cartel de la primera entrada (una vez por dispositivo): beta, aviso legal y lo que se viene, en 3 partes. */
export function showAviso(onDone: () => void) {
  if (localStorage.getItem(LS_AVISO)) return onDone();
  let page = 0;
  const host = document.createElement('div');
  host.className = 'welcome';
  host.setAttribute('role', 'dialog');
  host.setAttribute('aria-modal', 'true');
  host.setAttribute('aria-label', 'Antes de empezar');
  host.style.zIndex = '60';
  const paint = () => {
    const last = page === AVISO_PAGES.length - 1;
    host.innerHTML = `<div class="welcome-in wb">${AVISO_PAGES[page]}
      <button type="button" class="wbtn" data-a="${last ? 'ok' : 'next'}">${last ? 'Entendido, empezar' : 'Siguiente'}</button>
      ${page ? '<button type="button" class="wlink" data-a="back">Atrás</button>' : ''}
      <div class="wdots" aria-hidden="true">${AVISO_PAGES.map((_, i) => `<i${i === page ? ' class="on"' : ''}></i>`).join('')}</div>
    </div>`;
  };
  host.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a;
    if (a === 'next') page++;
    if (a === 'back') page--;
    if (a === 'ok') {
      localStorage.setItem(LS_AVISO, '1');
      host.remove();
      return onDone();
    }
    if (a) paint();
  });
  paint();
  document.body.appendChild(host);
}
