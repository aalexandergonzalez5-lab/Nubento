/**
 * El chat de Nubi: globos, botones con la pregunta que sigue y un menú de temas. Se abre desde el inicio y desde el mapa.
 * La charla vive solo en esta pantalla: no se guarda en el celu ni en el servidor.
 */
import { uso } from '../estadisticas.ts';
import './chat.css';
import { PREGUNTA_MAX, type Contexto, type SondeoDe } from '../../shared/nubi.ts';
import { esc } from '../ui/panel.ts';
import { veredicto } from '../inicio/texto.ts';
import { GLOSARIO } from './glosario.ts';
import { nubiSvg, type Animo } from './personaje.ts';
import { RUTA, animoDe, reconocer, responder, type Entrada, type PreguntaId, type Respuesta } from './respuestas.ts';

export interface ChatCtx {
  /** Lo que se sabe del lugar; null si todavía no eligió uno. */
  entrada(): Entrada | null;
  nombre(): string;
  /** Lo que no se sepa lo puede contestar una IA externa. */
  ia(): boolean;
  abrir(d: NonNullable<Respuesta['ir']>, en?: { lon: number; lat: number }): void;
  buscar(): void;
  alAbrir(): void;
}
type Msg =
  | { de: 'yo'; t: string }
  | { de: 'lugar'; t: string }
  /** `viva`: se rehace mientras le falten datos (r.fuente vacía). */
  | { de: 'nubi'; r: Respuesta | null; viva?: (e: Entrada) => Respuesta };

const TEMAS: [string, string[]][] = [
  ['Planes', ['¿Hoy se come asado?', '¿Está para la pileta?', '¿Salgo a correr?', '¿Se juega el partido?', '¿Cómo viene el finde?']],
  ['En casa', ['¿Cuelgo la ropa?', '¿Lavo el auto?', '¿Riego las plantas?', '¿Duermo con la ventana abierta?', '¿Saco al perro?']],
  ['Antes de salir', ['¿Qué me pongo?', '¿Llevo paraguas?', '¿Llevo campera?', '¿Puedo ir en moto?']],
  ['El tiempo', ['¿Va a llover?', '¿Viene una tormenta?', '¿Hay alertas?', '¿Hay rayos cerca?', '¿Cuándo refresca?', '¿Cómo va a estar en Navidad?']],
  ['Para curiosos', ['Contame algo', '¿Qué tormenta cazo ahora?', '¿Qué parámetros severos hay en mi zona?']],
];
const SIGUE: Record<PreguntaId, string[]> = {
  tormenta: ['¿Hay rayos cerca?', '¿Y mañana?', '¿Hay alertas?'],
  lluvia: ['¿A qué hora llueve mañana?', '¿Y mañana?', '¿Y el finde?'],
  ropa: ['¿Y mañana?', '¿Qué día llueve?'],
  ponerme: ['¿Y a la noche?', '¿Y mañana?'],
  severo: ['¿Y mañana?', '¿Qué es el CAPE?'],
  potencial: ['¿Qué es una supercelda?', '¿Viene una tormenta?'],
};
const CONTAME = /^(contame algo|contame algo mas|otro dato|sabias que)$/;
const clave = (e: Entrada) => `${e.p.lat.toFixed(2)},${e.p.lon.toFixed(2)}`;

export class Chat {
  abierto = false;
  private el = document.createElement('div');
  private c: ChatCtx;
  private ms: Msg[] = [];
  private lugar = '';
  private ctx: Contexto | undefined;
  /** El sondeo del que se habla (se elige desde su ficha, o preguntando por uno). */
  private sondeo: (SondeoDe & { lat?: number; lon?: number }) | null = null;
  private temas = false;
  private vistos = 0;
  private html = '';
  private animo: Animo | '' = '';
  private volver: HTMLElement | null = null;
  private dato = Math.floor(Math.random() * GLOSARIO.length);

  constructor(c: ChatCtx) {
    this.c = c;
    this.el.className = 'nch';
    this.el.hidden = true;
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', 'Charla con Nubi');
    this.el.innerHTML = `<div class="nch-in">
      <header><button type="button" class="nch-cara" data-n="cara" aria-label="Tocá a Nubi para que te cuente algo"></button><div><h2>Nubi</h2><button type="button" class="nch-lugar" data-n="lugar"></button></div><button type="button" class="nch-x" data-n="cerrar" aria-label="Cerrar">✕</button></header>
      <p class="nch-sd" hidden><span></span><button type="button" data-n="sinsondeo">Dejar el sondeo</button></p>
      <div class="nch-ms" role="log" aria-live="polite" tabindex="0"></div>
      <div class="nch-temas" hidden>${TEMAS.map(([t, qs]) => `<h3>${t}</h3><div>${qs.map((q) => `<button type="button" data-p="${q}">${q}</button>`).join('')}</div>`).join('')}</div>
      <form><button type="button" class="nch-mas" data-n="temas" aria-expanded="false">Temas</button><input name="q" maxlength="${PREGUNTA_MAX}" placeholder="Escribile a Nubi…" aria-label="Tu mensaje para Nubi" autocomplete="off" enterkeyhint="send"><button type="submit" aria-label="Enviar"><svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path d="M4 12 20 4l-5 16-3.4-6.4z" fill="currentColor"/></svg></button><small hidden>Si no la sé, la contesta una IA externa: no pongas datos personales.</small></form></div>`;
    document.body.append(this.el);
    this.el.addEventListener('click', (e) => this.click(e.target as HTMLElement));
    this.el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.cerrar();
      if (e.key !== 'Tab') return;
      // El foco no se escapa a lo que queda tapado.
      const fs = [...this.el.querySelectorAll<HTMLElement>('button, input, a[href], [tabindex="0"]')].filter((x) => x.offsetParent);
      const i = e.shiftKey ? 0 : fs.length - 1;
      if (document.activeElement === fs[i]) {
        e.preventDefault();
        fs[fs.length - 1 - i].focus();
      }
    });
    const f = this.el.querySelector('form')!;
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const q = String(new FormData(f).get('q') ?? '').trim();
      if (q.length < 2) return;
      f.reset();
      void this.decir(q);
    });
    // El botón «atrás» del celu cierra el chat, no la página.
    addEventListener('popstate', () => this.abierto && this.ocultar());
  }

  abrir(pregunta?: string, sondeo?: SondeoDe & { lat: number; lon: number }) {
    if (sondeo) this.sondeo = sondeo;
    if (!this.abierto) {
      uso('nubi');
      this.abierto = true;
      this.volver = document.activeElement as HTMLElement | null;
      this.el.hidden = false;
      history.pushState({ ...(history.state as object | null), chat: true }, '');
      this.c.alAbrir();
    }
    this.pintar();
    if (pregunta) void this.decir(pregunta);
    // En el celu no se abre el teclado solo: taparía los botones.
    (matchMedia('(pointer: fine)').matches ? this.el.querySelector('input') : this.el.querySelector<HTMLElement>('.nch-ms'))?.focus({ preventScroll: true });
  }
  cerrar() {
    if (!this.abierto) return;
    if ((history.state as { chat?: boolean } | null)?.chat) history.back();
    else this.ocultar();
  }
  private ocultar() {
    this.abierto = false;
    this.el.hidden = true;
    this.volver?.focus?.({ preventScroll: true });
  }
  /** Se va a otra pantalla: primero sale del historial, así «atrás» no pasa dos veces por el mismo lugar. */
  private irse(f: () => void) {
    addEventListener('popstate', () => f(), { once: true });
    this.cerrar();
  }

  private saludo = (e: Entrada): Respuesta => {
    const h = Number(new Date(e.now).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'America/Argentina/Buenos_Aires' }));
    const v = veredicto({ now: e.now, p: e.p, inicio: e.inicio, avisos: e.avisos, modelos: e.modelos });
    return {
      titulo: h < 6 || h >= 20 ? '¡Buenas noches!' : h < 13 ? '¡Buen día!' : '¡Buenas tardes!',
      texto: `${v.titulo}${/[.…!?]$/.test(v.titulo) ? '' : '.'} ${v.texto}`,
      ir: v.ir ?? undefined,
      fuente: e.inicio && e.avisos ? 'Avisos oficiales, satélite, rayos y modelos.' : '',
      seguir: v.tono === 'rojo' || v.tono === 'naranja' || v.tono === 'amarillo' ? ['¿Viene una tormenta?', '¿Hay rayos cerca?', '¿Hay alertas?', '¿Y mañana?'] : h >= 18 ? ['¿Mañana se come asado?', '¿Llueve mañana?', '¿Duermo con la ventana abierta?', '¿Cómo viene el finde?'] : ['¿Hoy se come asado?', '¿Va a llover?', '¿Cuelgo la ropa?', '¿Llevo campera?', '¿Lavo el auto?'],
    };
  };

  /** Con datos nuevos o cada vez que cambia algo. */
  pintar() {
    if (!this.abierto) return;
    const e = this.c.entrada();
    if (e && clave(e) !== this.lugar) {
      if (this.ms.some((m) => m.de === 'yo')) this.ms.push({ de: 'lugar', t: `Ahora hablamos de ${this.c.nombre()}` });
      else this.ms = [];
      this.lugar = clave(e);
      this.ctx = undefined;
      // Viene de la ficha de un sondeo: arranca por ahí, sin el saludo.
      if (!this.sondeo || this.ms.length) this.ms.push({ de: 'nubi', r: null, viva: this.saludo });
    }
    if (e) for (const m of this.ms) if (m.de === 'nubi' && m.viva && !m.r?.fuente) m.r = m.viva(e);
    this.el.querySelector('.nch-lugar')!.textContent = e ? `${this.c.nombre()} · cambiar` : 'Elegir lugar';
    this.el.querySelector<HTMLElement>('form small')!.hidden = !this.c.ia();
    const t = this.el.querySelector<HTMLElement>('.nch-temas')!;
    t.hidden = !this.temas;
    this.el.querySelector('[data-n="temas"]')!.setAttribute('aria-expanded', String(this.temas));
    const ult = this.ms[this.ms.length - 1];
    const pensando = ult?.de === 'nubi' && !ult.r;
    this.cara(!e ? 'hola' : pensando ? 'pensar' : animoDe(veredicto({ now: e.now, p: e.p, inicio: e.inicio, avisos: e.avisos, modelos: e.modelos }).tono, e.dia));
    const sd = this.el.querySelector<HTMLElement>('.nch-sd')!;
    sd.hidden = !this.sondeo;
    if (this.sondeo) sd.firstElementChild!.textContent = `Hablamos del sondeo de ${this.sondeo.nombre}`;
    const html = e || this.ms.length ? this.ms.map((m, i) => this.globo(m, i === this.ms.length - 1, i >= this.vistos)).join('') : '<div class="nch-g nubi"><h3>¡Hola! Soy Nubi</h3><p>Decime de qué lugar querés saber y te cuento cómo viene el tiempo.</p><button type="button" class="nch-ir" data-n="lugar">Elegir lugar</button></div>';
    if (html === this.html) return;
    this.html = html;
    const box = this.el.querySelector<HTMLElement>('.nch-ms')!;
    const nuevo = this.vistos !== this.ms.length || pensando;
    box.innerHTML = html;
    this.vistos = this.ms.length;
    // Se baja a lo último, pero sin pasarse del comienzo de la respuesta.
    if (nuevo || ult?.de === 'nubi') {
      const g = [...box.querySelectorAll<HTMLElement>('.nch-g')];
      const yo = g[g.length - 2]?.classList.contains('yo') ? g[g.length - 2] : g[g.length - 1];
      box.scrollTop = Math.min(box.scrollHeight, (yo?.offsetTop ?? 0) - 14);
    }
  }

  private cara(a: Animo) {
    if (this.animo === a) return;
    this.animo = a;
    this.el.querySelector('.nch-cara')!.innerHTML = nubiSvg(a, 'nu-gc');
  }

  private globo(m: Msg, ultimo: boolean, nuevo: boolean): string {
    const n = nuevo ? ' nuevo' : '';
    if (m.de === 'lugar') return `<p class="nch-l">${esc(m.t)}</p>`;
    if (m.de === 'yo') return `<div class="nch-g yo${n}">${esc(m.t)}</div>`;
    const r = m.r;
    if (!r) return '<div class="nch-g nubi pensando" aria-label="Nubi está pensando"><i></i><i></i><i></i></div>';
    return `<div class="nch-g nubi${n}">${r.entendi ? `<p class="nch-e">${esc(r.entendi)}</p>` : ''}<h3>${esc(r.titulo)}</h3>${r.texto ? `<p>${esc(r.texto)}</p>` : ''}${r.puntos?.length ? `<ul>${r.puntos.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${r.links?.length ? `<div class="nch-l"><b>${/^De /.test(r.fuente ?? '') ? (r.links.length > 1 ? 'Fuente y para leer más' : 'Fuente') : 'Para leer más'}</b>${r.links.map((k) => `<a href="${esc(k.url)}" target="_blank" rel="noopener">${esc(k.texto)}</a>`).join('')}</div>` : ''}${r.ir ? `<button type="button" class="nch-ir" data-ir="${r.ir}"${r.en ? ` data-en="${r.en.lon},${r.en.lat}"` : ''}>${r.ir === 'acp' || r.ir === 'alertas' ? 'Ver el aviso' : 'Ver en el mapa'}</button>` : ''}${r.fuente ? `<p class="nch-f">${esc(r.fuente)}</p>` : ''}</div>${ultimo && r.seguir?.length ? `<div class="nch-s${n}">${r.seguir.map((x) => `<button type="button" data-p="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}`;
  }

  /** Alguien le dice algo a Nubi. Lo que sabe un botón se contesta acá mismo; el resto, el servidor. */
  async decir(q: string) {
    const e = this.c.entrada(), p = e?.p ?? (this.sondeo?.lat !== undefined ? { lat: this.sondeo.lat, lon: this.sondeo.lon! } : null);
    if (!p) return this.c.buscar();
    this.temas = false;
    this.ms.push({ de: 'yo', t: q });
    const m: Extract<Msg, { de: 'nubi' }> = { de: 'nubi', r: null };
    this.ms.push(m);
    if (this.ms.length > 60) {
      this.ms.splice(0, this.ms.length - 60);
      this.vistos = Math.min(this.vistos, 58);
    }
    const id = this.sondeo ? null : reconocer(q);
    if (CONTAME.test(q.toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').trim())) {
      const t = GLOSARIO[this.dato++ % GLOSARIO.length];
      m.r = { titulo: `¿Sabés qué es? ${t.t}`, texto: t.d, fuente: 'Glosario de Nubento.', links: t.url ? [{ texto: 'Leer más (en inglés o en la fuente oficial)', url: t.url }] : undefined, seguir: ['Otro dato', '¿Va a llover?'] };
      return this.pintar();
    }
    if (id === 'ruta') {
      m.r = RUTA;
      return this.pintar();
    }
    if (id) {
      m.viva = (x) => ({ ...responder(id, x), seguir: SIGUE[id] });
      this.ctx = { temas: [id], fechas: [], lugar: null };
      return this.pintar();
    }
    this.pintar();
    const donde = this.lugar;
    try {
      const x = await fetch('/api/nubi', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pregunta: q, antes: this.sondeo ? { temas: [], fechas: [], lugar: null, ...this.ctx, sondeo: { id: this.sondeo.id, t: this.sondeo.t, nombre: this.sondeo.nombre } } : this.ctx, lat: +p.lat.toFixed(2), lon: +p.lon.toFixed(2) }), signal: AbortSignal.timeout(75_000) });
      const j = (await x.json()) as Respuesta & { error?: string };
      if (x.ok && j.ctx && this.lugar === donde) this.ctx = j.ctx;
      if (x.ok && j.sondeo) this.sondeo = { ...this.sondeo, ...j.sondeo };
      m.r = x.ok ? j : { titulo: 'No pude contestar', texto: j.error ?? 'Probá de nuevo en un rato.', fuente: '', seguir: [q] };
    } catch {
      m.r = { titulo: 'No me pude conectar', texto: 'Fijate si tenés internet y probá de nuevo.', fuente: '', seguir: [q] };
    }
    this.pintar();
  }

  private click(t: HTMLElement) {
    if (t === this.el) return this.cerrar();
    const p = t.closest<HTMLElement>('[data-p]')?.dataset.p;
    if (p) return void this.decir(p);
    const ir = t.closest<HTMLElement>('[data-ir]');
    if (ir) {
      const [lon, lat] = (ir.dataset.en ?? '').split(',').map(Number);
      return this.irse(() => this.c.abrir(ir.dataset.ir as NonNullable<Respuesta['ir']>, ir.dataset.en ? { lon, lat } : undefined));
    }
    switch (t.closest<HTMLElement>('[data-n]')?.dataset.n) {
      case 'cerrar': return this.cerrar();
      case 'lugar': return this.c.buscar();
      case 'sinsondeo':
        this.sondeo = null;
        return this.pintar();
      case 'cara': return void this.decir('Contame algo');
      case 'temas':
        this.temas = !this.temas;
        this.pintar();
    }
  }
}
