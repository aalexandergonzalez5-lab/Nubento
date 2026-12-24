/**
 * Tutorial guiado, en dos recorridos cortos (cada uno, una vez por dispositivo): el de la pantalla de inicio, al entrar, y
 * el del mapa, la primera vez que se abre. Resalta cada parte con un globito. Lo que no está en pantalla se saltea.
 */
type Recorrido = 'inicio' | 'mapa';
/** Cambia la clave cuando cambia el recorrido: así todos lo ven de nuevo una vez. */
const CLAVE: Record<Recorrido, string> = { inicio: 'nb.tour.inicio1', mapa: 'nb.tour.mapa1' };

interface Paso {
  sel: string;
  t: string;
  d: string;
}

const PASOS: Record<Recorrido, Paso[]> = {
  inicio: [
    { sel: '.ini-lugar', t: 'Tu lugar', d: 'Todo lo de esta pantalla es de acá. Tocalo para mirar otra localidad.' },
    { sel: '.ini-ahora', t: 'El tiempo ahora', d: 'Lo que mide la estación oficial más cercana. Lo que no mide lo completa un modelo, y te lo aclara.' },
    { sel: '[data-s="veredicto"]', t: '¿Viene algo?', d: 'El resumen de tu zona: avisos oficiales y tormentas que se acercan, con el tiempo que les falta.' },
    { sel: '[data-s="nubi"]', t: 'Nubi, tu asistente', d: 'Preguntale lo que quieras: si llueve, si colgás la ropa, si hoy se come asado…' },
    { sel: '.ini-tabs', t: 'Para ver más', d: '<b>Ahora:</b> próximas horas y estaciones. <b>Severo:</b> mapa de riesgo. <b>Días:</b> pronóstico y cada modelo. <b>Tops:</b> dónde hizo más calor, frío, viento o llovió más, y los ríos que más crecieron. <b>Sol y Luna:</b> el cielo.' },
    { sel: '.ini-dock', t: 'El mapa', d: 'Satélite, seguimiento de tormentas, rayos, frentes, alertas, ríos, estaciones y sondeos. Tocá uno y se abre.' },
    { sel: '[data-i="campana"]', t: 'Avisos', d: 'Prendé la campanita y te avisamos si algo se acerca a tu zona.' },
    { sel: '[data-i="ajustes"]', t: 'Ajustes', d: 'Tema claro u oscuro y más. Este tutorial también queda ahí.' },
  ],
  mapa: [
    { sel: '.rb-prod', t: 'Qué estás viendo', d: 'El nombre y la hora de la imagen. Tocalo para cambiarla.' },
    { sel: ':root[data-modo="celu"] .rb-capas, :root[data-modo="compu"] .rtabs', t: 'Capas', d: 'Nubes, lluvia, rayos, granizo y más. En «Más» está la pantalla dividida.' },
    { sel: '.rb-line', t: 'Para atrás en el tiempo', d: 'Tocá ▶ para animar o arrastrá la barra, hasta 24 horas atrás. «Ahora» te trae a la última imagen.' },
    { sel: '[data-q="guardar"]', t: 'Guardar y compartir', d: 'Bajá la imagen o la animación, o mandá el link a un amigo.' },
    { sel: '.fondo-btn', t: 'Mapa de fondo', d: 'Topográfico, relieve, foto satelital, calles…' },
    { sel: '.lapiz-btn', t: 'Modo análisis', d: 'Dibujá con lápiz, flechas y frentes, o medí: distancias, superficies, a qué velocidad va una tormenta y cuándo llega.' },
    { sel: ':root[data-modo="celu"] #handle, .tabs', t: 'El panel', d: 'Lugar, avisos oficiales, ríos y sondeos. En el celu, arrastralo para subirlo o bajarlo.' },
    { sel: '#ir-inicio', t: 'Volver', d: 'El logo te lleva de nuevo al inicio.' },
  ],
};

const aLaVista = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.offsetWidth > 0 && e.offsetHeight > 0) ?? null;
let cerrar: (() => void) | null = null;

/** Muestra un recorrido si no se vio (o siempre, con `forzar`); `fin` se llama al terminar o si no hacía falta. */
export function showTour(cual: Recorrido, forzar = false, fin: () => void = () => {}) {
  if (cerrar) return;
  if (!forzar && localStorage.getItem(CLAVE[cual])) return fin();
  const pasos = PASOS[cual].filter((p) => aLaVista(p.sel));
  if (!pasos.length) return fin();
  let i = 0;
  // Tapa la pantalla: un toque afuera no abre nada sin querer.
  const capa = document.createElement('div');
  capa.className = 'tour-capa';
  const ring = document.createElement('div');
  ring.className = 'tour-ring';
  const tip = document.createElement('div');
  tip.className = 'tour-tip';
  tip.setAttribute('role', 'dialog');
  tip.setAttribute('aria-modal', 'true');
  tip.setAttribute('aria-label', 'Tutorial');
  document.body.append(capa, ring, tip);

  const salir = (visto: boolean) => {
    if (visto) localStorage.setItem(CLAVE[cual], '1');
    clearInterval(reloj);
    removeEventListener('resize', ubicar);
    document.removeEventListener('scroll', ubicar, true);
    document.removeEventListener('keydown', tecla, true);
    for (const x of [capa, ring, tip]) x.remove();
    cerrar = null;
    if (visto) {
      if (cual === 'inicio') document.querySelector('#inicio')?.scrollTo({ top: 0 });
      fin();
    }
  };
  cerrar = () => salir(false);

  function ubicar() {
    const el = aLaVista(pasos[i].sel);
    // Se fue a otra pantalla (botón «atrás»): queda para la próxima.
    if (!el) return salir(false);
    const r = el.getBoundingClientRect(), W = innerWidth, H = innerHeight, tw = Math.min(330, W - 24), p = 6, th = tip.offsetHeight;
    const izq = Math.max(3, r.left - p), der = Math.min(W - 3, r.right + p);
    ring.style.cssText = `left:${izq}px;top:${r.top - p}px;width:${der - izq}px;height:${r.height + p * 2}px`;
    const y = r.bottom + 14 + th < H ? r.bottom + 14 : r.top - 14 - th;
    tip.style.width = `${tw}px`;
    tip.style.top = `${Math.min(H - th - 10, Math.max(10, y))}px`;
    tip.style.left = `${Math.min(W - tw - 12, Math.max(12, r.left + r.width / 2 - tw / 2))}px`;
  }
  function pintar() {
    const p = pasos[i], ult = i === pasos.length - 1;
    tip.innerHTML = `<b class="tour-t">${p.t}</b><p>${p.d}</p><div class="tour-nav"><span>${i + 1} de ${pasos.length}</span>${ult ? '' : '<button type="button" data-t="fin">Saltar</button>'}${i ? '<button type="button" data-t="-1">Atrás</button>' : ''}<button type="button" class="tour-next" data-t="1">${ult ? 'Listo' : 'Siguiente'}</button></div>`;
    // En el inicio hay partes más abajo: se acomoda dejando lugar para el globito (la barra de arriba y la de abajo no se mueven).
    const el = aLaVista(p.sel);
    if (cual === 'inicio' && el && getComputedStyle(el).position !== 'fixed') el.scrollIntoView({ block: el.offsetHeight > innerHeight / 2 ? 'start' : 'center' });
    ubicar();
    tip.querySelector<HTMLElement>('.tour-next')?.focus({ preventScroll: true });
  }
  const mover = (d: number) => {
    i = Math.max(0, i + d);
    if (i >= pasos.length) salir(true);
    else pintar();
  };
  const tecla = (e: KeyboardEvent) => {
    if (e.key === 'Escape') salir(true);
    else if (e.key === 'ArrowRight') mover(1);
    else if (e.key === 'ArrowLeft') mover(-1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  tip.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-t]')?.dataset.t;
    if (a === 'fin') salir(true);
    else if (a) mover(Number(a));
  });
  addEventListener('resize', ubicar);
  document.addEventListener('scroll', ubicar, true);
  document.addEventListener('keydown', tecla, true);
  // Los datos que van llegando corren las cosas de lugar.
  const reloj = setInterval(ubicar, 400);
  pintar();
}

/** El recorrido del inicio: espera un poco a que lleguen los datos del lugar, así hay algo para mostrar. */
export function tourInicio(forzar: boolean, listo: () => boolean, fin: () => void) {
  if (!forzar && localStorage.getItem(CLAVE.inicio)) return fin();
  const t0 = Date.now();
  const ver = () => {
    if (!document.documentElement.classList.contains('en-inicio')) return;
    if (!listo() && Date.now() - t0 < 6000) return void setTimeout(ver, 250);
    showTour('inicio', forzar, fin);
  };
  setTimeout(ver, 500);
}
