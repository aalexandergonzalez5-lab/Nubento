/** «Guardar o compartir»: foto o animación, en qué medida y con qué cosas encima. */
import { canMakeVideo, copyLink, crear, esCancelado, FORMATOS, type CaptureSource, type Corte, type Formato, type Pedido, type Velocidad } from './captura.ts';
import { pasoDe } from '../../shared/historia.ts';
import { RR_HISTORY } from '../../shared/lluvia.ts';
import { ICO, resultado, trazo, ventana } from '../ui/salida.ts';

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
const q: Pedido = { formato: 'v', animacion: false, gif: false, velocidad: 'normal' };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const VEL: [Velocidad, string][] = [['lenta', 'Lenta'], ['normal', 'Normal'], ['rapida', 'Rápida']];

export function abrirGuardado(G: Guardado, animacion = false) {
  const solo = G.tormenta(), v = ventana(solo ? esc(solo) : 'Guardar o compartir'), corte: Corte = { cancelado: false };
  const video = canMakeVideo();
  if (!video) q.gif = true;
  if (animacion) q.animacion = true;
  const seg = (k: string, nombre: string, xs: [string, string][], on: string) => `<div class="seg" role="group" aria-label="${nombre}">${xs.map(([id, t]) => `<button type="button" data-${k}="${id}" aria-pressed="${id === on}">${t}</button>`).join('')}</div>`;
  const pintar = () => {
    const per = G.periodo();
    if (!per) q.animacion = false;
    v.el.innerHTML = `${seg('tipo', 'Qué guardar', [['foto', `${trazo(ICO.foto)}Foto`], ['anim', `${trazo(ICO.animacion)}Animación`]], q.animacion ? 'anim' : 'foto')}
      <h3>Formato</h3>
      <div class="cap-fs">${(Object.keys(FORMATOS) as Formato[]).map((f) => { const x = FORMATOS[f], k = 30 / Math.max(x.w, x.h); return `<button type="button" data-f="${f}" aria-pressed="${f === q.formato}"><span><i style="width:${Math.round(x.w * k)}px;height:${Math.round(x.h * k)}px"></i></span><b>${x.nombre}</b><small>${x.para}</small></button>`; }).join('')}</div>
      <h3>Qué se ve encima</h3>
      <div class="cap-cs">${G.capas.map((c) => `<button type="button" data-capa="${c.id}" aria-pressed="${c.puesta()}">${trazo(ICO_CAPA[c.id], 18)}${c.nombre}</button>`).join('')}</div>
      ${solo ? `<p class="cap-nota">${q.animacion ? 'La cámara va con ella desde que se la ve.' : 'Sale ella en el medio.'}</p>` : ''}
      ${q.animacion ? `${solo ? '' : `<h3>Cuánto tiempo</h3>${seg('min', 'Cuánto tiempo', RR_HISTORY.map((m) => [String(m), `${m / 60} h`]), String(G.minutos()))}`}<h3>Velocidad</h3>${seg('v', 'Velocidad', VEL, q.velocidad)}${video ? `<h3>Archivo</h3>${seg('gif', 'Archivo', [['no', 'Video'], ['si', 'GIF']], q.gif ? 'si' : 'no')}` : ''}<p class="cap-nota">De ${per}.${G.minutos() > 360 ? ` Una imagen cada ${pasoDe(G.minutos())} minutos: tarda más en armarse.` : ''}${q.gif ? ' El GIF pesa más y se ve con menos detalle que el video.' : ''}</p>` : `<p class="cap-nota">Sale lo que estás viendo, con la hora, la escala y la fuente.${per ? '' : ' Todavía hay una sola imagen: no alcanza para animar.'}</p>`}
      <button type="button" class="cap-ok" data-c="crear">${q.animacion ? 'Crear animación' : 'Crear foto'}</button>
      <button type="button" class="cap-txt" data-c="link">${trazo(ICO.link, 18)}Copiar el link de esta vista</button>
      <p class="cap-msg" aria-live="polite"></p>`;
    if (!per) v.el.querySelector<HTMLButtonElement>('[data-tipo="anim"]')!.disabled = true;
    v.el.onclick = click;
    if (q.animacion) G.src.adelantar();
  };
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
    else if (d.capa) { const c = G.capas.find((x) => x.id === d.capa)!; c.poner(!c.puesta()); }
    else return;
    const sel = Object.entries(d).map(([k, x]) => `[data-${k}="${x}"]`).join('');
    pintar();
    v.el.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
  }
  async function hacer() {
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
