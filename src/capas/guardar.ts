/** «Guardar o compartir»: foto o animación, en qué medida y con qué cosas encima. */
import { canMakeVideo, copyLink, crear, entreHoras, esCancelado, FORMATOS, planDe, type CaptureSource, type Corte, type Formato, type Pedido, type Velocidad } from './captura.ts';
import { hhmmDia } from './logic.ts';
import { pasoDe } from '../../shared/historia.ts';
import { RR_HISTORY } from '../../shared/lluvia.ts';
import { ICO, resultado, trazo, ventana } from '../ui/salida.ts';

import { conCuenta } from '../registro.ts';

export interface Guardado {
  src: CaptureSource;
  link(): string;
  /** «20:40 a 21:40», o '' si hay una sola imagen. */
  periodo(): string;
  /** La tormenta que se está siguiendo: sale solo ella, en el medio. */
  tormenta(): string | null;
  /** Hasta dónde llega la barra de tiempo (min), y cambiarlo (termina cuando llegó la lista). */
  minutos(): number;
  ponerMinutos(m: number): Promise<void>;
  capas: { id: 'rayos' | 'megarrayos' | 'acp' | 'alertas' | 'seguimiento'; nombre: string; puesta(): boolean; poner(si: boolean): void }[];
}

const ICO_CAPA = { rayos: ICO.rayo, megarrayos: ICO.megarrayo, acp: ICO.zona, alertas: ICO.alerta, seguimiento: ICO.camino };
/** Lo último que se eligió, mientras la página esté abierta. */
const q: Pedido = { formato: 'v', animacion: false, gif: false, velocidad: 'normal', desde: null, hasta: null, acercar: true };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const VEL: [Velocidad, string][] = [['lenta', 'Lenta'], ['normal', 'Normal'], ['rapida', 'Rápida']];

export function abrirGuardado(G: Guardado, animacion = false) {
  const solo = G.tormenta(), v = ventana(solo ? esc(solo) : 'Guardar o compartir'), corte: Corte = { cancelado: false };
  const video = canMakeVideo();
  if (!video) q.gif = true;
  if (animacion) q.animacion = true;
  q.desde = q.hasta = null;
  const rango = () => entreHoras(G.src.count(), (i) => G.src.time(i), q.desde, q.hasta);
  const seg = (k: string, nombre: string, xs: [string, string][], on: string) => `<div class="seg" role="group" aria-label="${nombre}">${xs.map(([id, t]) => `<button type="button" data-${k}="${id}" aria-pressed="${id === on}">${t}</button>`).join('')}</div>`;
  const pintar = () => {
    const per = G.periodo();
    if (!per) q.animacion = false;
    v.el.innerHTML = `${seg('tipo', 'Qué guardar', [['foto', `${trazo(ICO.foto)}Foto`], ['anim', `${trazo(ICO.animacion)}Animación`]], q.animacion ? 'anim' : 'foto')}
      <h3>Formato</h3>
      <div class="cap-fs">${(Object.keys(FORMATOS) as Formato[]).map((f) => { const x = FORMATOS[f], k = 30 / Math.max(x.w, x.h); return `<button type="button" data-f="${f}" aria-pressed="${f === q.formato}"><span><i style="width:${Math.round(x.w * k)}px;height:${Math.round(x.h * k)}px"></i></span><b>${x.nombre}</b><small>${x.para}</small></button>`; }).join('')}</div>
      <h3>Qué se ve encima</h3>
      <div class="cap-cs">${G.capas.map((c) => `<button type="button" data-capa="${c.id}" aria-pressed="${c.puesta()}">${trazo(ICO_CAPA[c.id], 18)}${c.nombre}</button>`).join('')}</div>
      ${solo ? `<p class="cap-nota">${q.animacion ? 'La cámara va con ella.' : 'Sale ella en el medio.'}</p>` : ''}
      ${q.animacion ? `${solo ? '' : `<h3>Cuánto tiempo</h3>${seg('min', 'Cuánto tiempo', RR_HISTORY.map((m) => [String(m), `${m / 60} h`]), String(G.minutos()))}`}${tramo()}${solo ? `<h3>¿Con zoom al empezar?</h3>${seg('cam', 'Con zoom al empezar', [['si', 'Sí, se acerca'], ['no', 'No, solo la sigue']], q.acercar ? 'si' : 'no')}` : ''}<h3>Velocidad</h3>${seg('v', 'Velocidad', VEL, q.velocidad)}${video ? `<h3>Archivo</h3>${seg('gif', 'Archivo', [['no', 'Video'], ['si', 'GIF']], q.gif ? 'si' : 'no')}` : ''}<p class="cap-nota"><span data-dura></span>${G.minutos() > 360 && !solo ? ` Una imagen cada ${pasoDe(G.minutos())} minutos.` : ''}${q.gif ? ' El GIF pesa más y se ve con menos detalle que el video.' : ''}</p>` : `<p class="cap-nota">Sale lo que estás viendo, con la hora, la escala y la fuente.${per ? '' : ' Todavía hay una sola imagen: no alcanza para animar.'}</p>`}
      <button type="button" class="cap-ok" data-c="crear">${q.animacion ? 'Crear animación' : 'Crear foto'}</button>
      <button type="button" class="cap-txt" data-c="link">${trazo(ICO.link, 18)}Copiar el link de esta vista</button>
      <p class="cap-msg" aria-live="polite"></p>`;
    if (!per) v.el.querySelector<HTMLButtonElement>('[data-tipo="anim"]')!.disabled = true;
    v.el.onclick = click;
    v.el.oninput = mover;
    if (q.animacion) (horas(), G.src.adelantar());
  };
  /** Desde y hasta qué hora: dos perillas sobre la misma barra. */
  function tramo() {
    const n = G.src.count(), [a, b] = rango();
    if (n < 3) return '';
    const p = (k: string, nombre: string, x: number) => `<input type="range" data-t="${k}" min="0" max="${n - 1}" value="${x}" aria-label="${nombre}">`;
    return `<h3>Desde y hasta</h3><div class="cap-rg"><p><b></b><b></b></p><div><i></i>${p('desde', 'Desde qué hora', a)}${p('hasta', 'Hasta qué hora', b)}</div></div>`;
  }
  /** Pone las horas elegidas y cuánto va a durar. */
  function horas() {
    const [a, b] = rango(), n = G.src.count(), c = v.el.querySelector<HTMLElement>('.cap-rg'), { idx, seg } = planDe(G.src, q);
    v.el.querySelector('[data-dura]')!.textContent = `${idx.length} imágenes, unos ${Math.round(seg)} segundos.`;
    if (!c) return;
    c.style.setProperty('--a', String(a / (n - 1)));
    c.style.setProperty('--b', String(b / (n - 1)));
    c.querySelectorAll('b').forEach((e, k) => (e.textContent = hhmmDia(G.src.time(k ? b : a))));
    c.querySelectorAll('input').forEach((e, k) => {
      e.value = String(k ? b : a);
      e.setAttribute('aria-valuetext', hhmmDia(G.src.time(k ? b : a)));
      // Con las dos pegadas al final, la de adelante tiene que ser la que todavía se puede mover.
      e.style.zIndex = !k && a > (n - 1) / 2 ? '2' : '1';
    });
  }
  function mover(e: Event) {
    const t = e.target as HTMLInputElement, n = G.src.count(), [a, b] = rango(), x = Number(t.value);
    if (t.dataset.t === 'desde') { const i = Math.min(x, b - 1); q.desde = i ? G.src.time(i) : null; }
    else if (t.dataset.t === 'hasta') { const i = Math.max(x, a + 1); q.hasta = i < n - 1 ? G.src.time(i) : null; }
    else return;
    horas();
  }
  const decir = (t: string) => { const m = v.el.querySelector('.cap-msg'); if (m) m.textContent = t; };
  /** Cambia cuánto tiempo abarca: hay que esperar la lista de imágenes nueva. */
  async function tiempo(m: number) {
    v.el.onclick = null;
    decir('Buscando las imágenes…');
    await G.ponerMinutos(m);
    pintar();
    v.el.querySelector<HTMLElement>(`[data-min="${m}"]`)?.focus({ preventScroll: true });
  }
  async function click(e: MouseEvent) {
    const b = (e.target as Element).closest<HTMLElement>('button'), d = b?.dataset;
    if (!d) return;
    if (d.c === 'crear') return hacer();
    if (d.c === 'link') {
      const r = await copyLink(G.link());
      return decir(r === 'copiado' ? 'Link copiado' : '');
    }
    if (d.min) return tiempo(Number(d.min));
    if (d.tipo) q.animacion = d.tipo === 'anim';
    else if (d.f) q.formato = d.f as Formato;
    else if (d.v) q.velocidad = d.v as Velocidad;
    else if (d.gif) q.gif = d.gif === 'si';
    else if (d.cam) q.acercar = d.cam === 'si';
    else if (d.capa) { const c = G.capas.find((x) => x.id === d.capa)!; c.poner(!c.puesta()); }
    else return;
    const sel = Object.entries(d).map(([k, x]) => `[data-${k}="${x}"]`).join('');
    pintar();
    v.el.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
  }
  async function hacer() {
    if (!(await conCuenta('guardar'))) return;
    v.ocupada(true);
    v.alCerrar = () => (corte.cancelado = true);
    v.el.onclick = null;
    v.el.innerHTML = `<div class="cap-va"><p class="cap-msg" aria-live="polite">${q.animacion ? 'Preparando las imágenes…' : 'Armando la foto…'}</p><progress max="1"${q.animacion ? ' value="0"' : ''}></progress><small>${q.animacion ? 'Dejá la pantalla prendida hasta que termine.' : ''}</small></div>`;
    try {
      const a = await crear(G.src, q, (f) => {
        const p = v.el.querySelector('progress');
        if (p && q.animacion) p.value = f;
        if (q.animacion) decir(`Armando la animación: ${Math.round(f * 100)} %`);
      }, corte);
      v.ocupada(false);
      if (!corte.cancelado) resultado(v, a, pintar);
    } catch (err) {
      v.ocupada(false);
      if (esCancelado(err) || corte.cancelado) return;
      v.alCerrar = null;
      pintar();
      decir(`No se pudo: ${(err as Error).message}.`);
    }
  }
  pintar();
}
