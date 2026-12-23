/**
 * Tutorial guiado (una vez por dispositivo, después de la bienvenida): resalta cada botón con un globito y se va
 * pasando con «Siguiente». Si un botón no está en pantalla, ese paso se saltea.
 */
export const LS_TOUR = 'nb.tour';

interface Step {
  sel: string | null;
  title: string;
  text: string;
}

const STEPS: Step[] = [
  { sel: '#ir-inicio', title: 'Volver al inicio', text: 'El logo te lleva a la pantalla de inicio, con lo de tu zona, el Sol y la Luna.' },
  { sel: '#status', title: 'Avisos del SMN', text: 'Acá ves si hay ACP o alertas vigentes. Tocalo para ir directo a verlas.' },
  { sel: '#buscar-btn', title: 'Ver otro lugar', text: 'Buscá cualquier localidad para chusmear su lluvia, alertas y tormentas, sin cambiar tu ubicación. También podés tocar el mapa.' },
  { sel: '.iconbtn.bell', title: 'Avisos al celu', text: 'Te avisa si se acerca una tormenta, caen rayos cerca o hay alerta en tu zona.' },
  { sel: '#ajustes-btn', title: 'Ajustes', text: 'Tema claro u oscuro, límites, localidades y más.' },
  { sel: '.fondo-btn', title: 'Mapa de fondo', text: 'Topográfico, relieve, foto satelital, calles… Elegís y ves al toque cómo queda.' },
  { sel: '.rb-prod', title: 'Qué estás viendo', text: 'El nombre y la hora de lo que hay en el mapa. Tocalo y elegís con fotos: intensidad, viento, granizo, satélite, rayos…' },
  { sel: '.rb-line', title: 'Para atrás en el tiempo', text: '▶ anima los últimos barridos. También podés arrastrar la barra, y con «Ahora» volvés al último.' },
  { sel: ':root[data-modo="celu"] .rb-capas, :root[data-modo="compu"] .rtabs', title: 'Cambiar rápido', text: 'Satélite, Seguimiento, Rayos, Severo y Más: cada uno muestra sus opciones con una foto. Un toque la prende, otro la apaga. En «Más» está la pantalla dividida y todas las opciones.' },
  { sel: '.tabs', title: 'Lugar, ACP, Alertas y Ríos', text: 'Lugar: el pronóstico simple de tu zona con la probabilidad de cada cosa (tocá cada fila para ver más). ACP y Alertas: los avisos oficiales, también los de Uruguay, Paraguay, Brasil y Chile. Ríos: altura, crecidas y sudestada. En el celu el panel arranca bajado: tocá una pestaña o arrastralo para subirlo, y bajalo igual.' },
  { sel: null, title: '📱 Un consejo', text: 'En el celu, probá el «modo escritorio» del navegador (menú ⋮ → «Sitio de escritorio»): se ve más mapa y más detalle. Y agregá Nubento a la pantalla de inicio para que abra más rápido.' },
];

export function showTour(force = false) {
  if (!force && localStorage.getItem(LS_TOUR)) return;
  const steps = STEPS;
  let i = 0;
  const ring = document.createElement('div');
  ring.className = 'tour-ring';
  const tip = document.createElement('div');
  tip.className = 'tour-tip';
  tip.setAttribute('role', 'dialog');
  tip.setAttribute('aria-live', 'polite');
  document.body.append(ring, tip);

  const end = () => {
    localStorage.setItem(LS_TOUR, '1');
    ring.remove();
    tip.remove();
    removeEventListener('resize', place);
  };
  function place() {
    // Si un botón no está en pantalla, ese paso se saltea.
    while (i < steps.length - 1 && steps[i].sel && !document.querySelector(steps[i].sel!)) i++;
    const s = steps[i];
    const el = s.sel ? document.querySelector<HTMLElement>(s.sel) : null;
    tip.innerHTML = `<b>${s.title}</b><p>${s.text}</p><div class="tour-nav"><span>${i + 1}/${steps.length}</span><button type="button" data-t="skip">Saltar</button><button type="button" class="tour-next" data-t="next">${i === steps.length - 1 ? 'Listo' : 'Siguiente'}</button></div>`;
    const W = innerWidth, H = innerHeight, tw = Math.min(320, W - 24);
    tip.style.width = `${tw}px`;
    if (!el) {
      ring.style.cssText = 'left:50%;top:50%;width:0;height:0';
      tip.style.left = `${(W - tw) / 2}px`;
      tip.style.top = `${H / 2 - tip.offsetHeight / 2}px`;
      return;
    }
    const r = el.getBoundingClientRect();
    const pad = 6;
    ring.style.cssText = `left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px`;
    const below = r.bottom + 14 + tip.offsetHeight < H;
    tip.style.top = `${below ? r.bottom + 14 : Math.max(8, r.top - 14 - tip.offsetHeight)}px`;
    tip.style.left = `${Math.min(W - tw - 12, Math.max(12, r.left + r.width / 2 - tw / 2))}px`;
  }
  tip.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-t]')?.dataset.t;
    if (a === 'skip') return end();
    if (a === 'next') {
      if (++i >= steps.length) return end();
      place();
    }
  });
  addEventListener('resize', place);
  place();
}
