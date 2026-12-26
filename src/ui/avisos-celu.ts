/**
 * Avisos al celu (notificaciones web): la campanita de arriba. Pide permiso, se suscribe con la clave del servidor y
 * le deja el punto (redondeado a ~1 km) y qué quiere recibir. Al abrir la web se vuelve a mandar la suscripción, por
 * si el servidor la perdió o cambió de clave.
 */
import { DEFAULT_PUSH_PREFS, type PushPrefs, type PushStatus } from '../../shared/avisos-push.ts';

const LS_KEY = 'nb.avisosCelu';

interface Saved {
  on: boolean;
  prefs: PushPrefs;
  lon: number | null;
  lat: number | null;
  place: string | null;
  /** La zona de los avisos va con la persona mientras tiene la web abierta. */
  seguir?: boolean;
}

export interface AvisosCeluCtx {
  /** Tu ubicación, si ya la compartiste. */
  loc(): { lon: number; lat: number } | null;
  /** Pide la ubicación (el botón «Mi ubicación»); responde cuando la tiene o null. */
  locate(): Promise<{ lon: number; lat: number } | null>;
  /** ¿Eligió el lugar de la lista o del mapa, en vez de usar el GPS? */
  elegido(): boolean;
  /** Nombre del lugar (si ya se sabe). */
  placeName(p: { lon: number; lat: number }): Promise<string | null>;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** Cada cuánto se mudan los avisos de alguien que se mueve. */
const MUDA_KM = 2, MUDA_MS = 60_000;
const r2 = (x: number) => Math.round(x * 100) / 100;

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

function read(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(LS_KEY) ?? 'null') as Saved | null;
    if (v) return { ...v, prefs: { ...DEFAULT_PUSH_PREFS, ...v.prefs } };
  } catch {
    /* nada */
  }
  return { on: false, prefs: { ...DEFAULT_PUSH_PREFS }, lon: null, lat: null, place: null };
}

const b64ToBytes = (b: string) => Uint8Array.from(atob(b.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b.length + 3) % 4)), (c) => c.charCodeAt(0));
const bytesToB64 = (a: ArrayBuffer | null) => (a ? btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');

export class AvisosCelu {
  private ctx: AvisosCeluCtx;
  private s = read();
  private btn: HTMLButtonElement;
  private dlg: HTMLDivElement;
  private msg = '';
  private busy = false;
  private mudado = 0;

  constructor(ctx: AvisosCeluCtx, before: HTMLElement) {
    this.ctx = ctx;
    this.btn = document.createElement('button');
    this.btn.type = 'button';
    this.btn.className = 'iconbtn bell';
    this.btn.title = 'Avisos al celu';
    this.btn.setAttribute('aria-label', 'Avisos al celu: tormentas, rayos, ACP y alertas de tu zona');
    this.btn.innerHTML = `<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.6 2H4.4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><i class="bell-dot"></i>`;
    before.before(this.btn);
    this.btn.addEventListener('click', () => this.open(true));

    this.dlg = document.createElement('div');
    this.dlg.className = 'ropts';
    this.dlg.setAttribute('role', 'dialog');
    this.dlg.setAttribute('aria-modal', 'true');
    this.dlg.setAttribute('aria-label', 'Avisos al celu');
    this.dlg.hidden = true;
    document.body.append(this.dlg);
    this.dlg.addEventListener('click', (e) => void this.onClick(e));
    this.dlg.addEventListener('change', (e) => void this.onChange(e));
    this.paintBtn();
    // También guarda la página en el celu para abrirla rápido (ver public/sw.js), haya o no avisos.
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {});
    this.s.seguir ??= !ctx.elegido();
    if (this.s.on) void this.resync();
  }

  private save() {
    localStorage.setItem(LS_KEY, JSON.stringify(this.s));
    this.paintBtn();
  }

  private paintBtn() {
    this.btn.classList.toggle('on', this.s.on);
  }

  get prendidos() {
    return this.s.on;
  }

  /** La persona se movió (GPS, con la web a la vista): los avisos pasan a ser de donde está. */
  async mover(p: { lon: number; lat: number }) {
    const { lon, lat } = this.s;
    if (!this.s.on || !this.s.seguir || this.busy || lon === null || lat === null || Date.now() - this.mudado < MUDA_MS) return;
    if (Math.hypot((p.lon - lon) * Math.cos((p.lat * Math.PI) / 180), p.lat - lat) * 111.2 < MUDA_KM) return;
    if (!supported() || Notification.permission !== 'granted') return;
    this.mudado = Date.now();
    const antes = { ...this.s };
    try {
      this.s.lon = r2(p.lon);
      this.s.lat = r2(p.lat);
      await this.send();
      this.s.place = await this.ctx.placeName(p).catch(() => null);
      this.save();
      if (!this.dlg.hidden) this.render();
    } catch {
      // Sin señal: queda como estaba y se prueba con la próxima posición.
      if (this.s.lon === r2(p.lon) && this.s.lat === r2(p.lat)) Object.assign(this.s, { lon: antes.lon, lat: antes.lat, place: antes.place });
    }
  }

  open(on: boolean) {
    this.dlg.hidden = !on;
    if (on) this.render();
  }

  private render() {
    const p = this.s.prefs;
    const sw = (k: 'acp' | 'alertas' | 'rayos' | 'resumen' | 'rios' | 'medido', t: string, h: string) =>
      `<label class="pc-row"><span><b>${t}</b><span class="muted small">${h}</span></span><input type="checkbox" class="switch" data-pc="${k}" ${p[k] ? 'checked' : ''}></label>`;
    const tor = (v: PushPrefs['tormentas'], l: string) => `<button type="button" data-pt="${v}" aria-pressed="${p.tormentas === v}">${l}</button>`;
    let body: string;
    if (!supported())
      body = isIos() && !standalone()
        ? `<p class="pc-note">En iPhone los avisos funcionan con Nubento en la pantalla de inicio: tocá <b>Compartir</b> → <b>Agregar a inicio</b>, abrí Nubento desde ese ícono y prendelos acá.</p>`
        : `<p class="pc-note">Este navegador no puede recibir notificaciones. Probá con Chrome, Edge, Firefox o Safari actualizados.</p>`;
    else if (Notification.permission === 'denied')
      body = `<p class="pc-note">Las notificaciones están bloqueadas para Nubento. Habilitalas en los permisos del sitio (el candado al lado de la dirección) y volvé acá.</p>`;
    else
      body = `
      <div class="pc-main">
        <div>
          <b>${this.s.on ? 'Prendidos' : 'Apagados'}</b>
          <span class="muted small">${this.s.on && this.s.lat !== null ? `Para ${esc(this.s.place ?? `${this.s.lat.toFixed(2)}, ${this.s.lon!.toFixed(2)}`)}` : 'Te avisamos aunque no tengas la web abierta.'}</span>
        </div>
        <button type="button" class="pc-big ${this.s.on ? 'off' : ''}" data-pa="${this.s.on ? 'off' : 'on'}" ${this.busy ? 'disabled' : ''}>${this.busy ? '…' : this.s.on ? 'Apagar' : 'Prender avisos'}</button>
      </div>
      ${this.s.on ? `<div class="pc-actions"><button type="button" class="link" data-pa="here">📍 Usar dónde estoy ahora</button><button type="button" class="link" data-pa="test">Mandarme una de prueba</button></div>` : ''}
      <label class="pc-row"><span><b>Que me sigan</b><span class="muted small">Si te movés con Nubento abierto, los avisos pasan a ser de donde estás. Con la web cerrada quedan en el último lugar.</span></span><input type="checkbox" class="switch" data-seguir ${this.s.seguir ? 'checked' : ''}></label>
      <h3 class="sec">Qué te avisamos</h3>
      ${sw('acp', 'ACP del SMN', 'Avisos a muy corto plazo que tocan tu zona. Se repite solo si pasa a severo.')}
      ${sw('alertas', 'Alertas oficiales', 'Amarilla, naranja o roja para tu zona: del SMN o, si estás en Uruguay, Paraguay, Brasil o Chile, del organismo de ese país.')}
      <div class="pc-row"><span><b>Tormentas que se acercan</b><span class="muted small">Solo si el satélite ve que va hacia tu zona: te avisa cuando viene (con foto, hora y qué puede traer), cuando está por llegar y, sin sonido, cuando pasó, se debilitó o se desvió.</span></span></div>
      <div class="pc-seg" role="group" aria-label="Qué tormentas">${tor('todas', 'Todas')}${tor('fuertes', 'Solo fuertes')}${tor('no', 'Ninguna')}</div>
      ${sw('rayos', 'Rayos cerca', 'Si cae un rayo a 16 km o menos y no te avisamos ya de una tormenta.')}
      ${sw('medido', 'Ráfagas y lluvia muy fuertes', 'Si una estación oficial cerca tuyo mide una ráfaga de 74 km/h o más con tormenta (93 sin ella), 30 mm en una hora o 100 mm en un día.')}
      ${sw('rios', 'Ríos crecidos y sudestada', 'Solo si estás a 3 km o menos de la orilla y el río llega (o se prevé que llegue) a su nivel de alerta o evacuación.')}
      ${sw('resumen', 'Potencial del día (modelos)', 'A la mañana, solo si ECMWF, GFS o ICON muestran señales de tormenta o granizo en tu zona.')}
      <p class="muted small">Tu ubicación se guarda redondeada (~1 km), cifrada, solo para avisarte. Si apagás los avisos, se borra. <a href="/terminos/#datos" target="_blank" rel="noopener">Cómo cuidamos tus datos</a>.</p>`;
    this.dlg.innerHTML = `<div class="sheet" role="document">
      <div class="sheet-head"><h2>🔔 Avisos al celu</h2><button type="button" class="link" data-pa="close">Cerrar</button></div>
      ${body}${this.msg ? `<p class="pc-msg">${esc(this.msg)}</p>` : ''}
    </div>`;
  }

  private async onClick(e: Event) {
    const t = e.target as HTMLElement;
    if (t === this.dlg) return this.open(false);
    const a = t.closest<HTMLElement>('[data-pa]')?.dataset.pa;
    const pt = t.closest<HTMLElement>('[data-pt]')?.dataset.pt as PushPrefs['tormentas'] | undefined;
    if (a === 'close') return this.open(false);
    if (pt) {
      this.s.prefs.tormentas = pt;
      this.save();
      this.render();
      if (this.s.on) void this.send();
      return;
    }
    if (!a || this.busy) return;
    this.busy = true;
    this.msg = '';
    this.render();
    try {
      if (a === 'on') await this.turnOn();
      if (a === 'off') await this.turnOff();
      if (a === 'here') await this.useHere();
      if (a === 'test') await this.test();
    } catch (err) {
      this.msg = (err as Error).message || 'No se pudo';
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async onChange(e: Event) {
    const el = e.target as HTMLInputElement;
    if (el.dataset.seguir !== undefined) {
      this.s.seguir = el.checked;
      this.save();
      const p = this.ctx.loc();
      if (el.checked && p && !this.ctx.elegido()) void this.mover(p);
      return;
    }
    const k = el.dataset.pc as 'acp' | 'alertas' | 'rayos' | 'resumen' | 'rios' | 'medido' | undefined;
    if (!k) return;
    this.s.prefs[k] = el.checked;
    this.save();
    if (this.s.on) await this.send().catch(() => {});
  }

  private async key(): Promise<PushStatus> {
    const r = await fetch('/api/push/clave');
    if (!r.ok) throw new Error('El servidor no tiene los avisos disponibles ahora');
    return (await r.json()) as PushStatus;
  }

  private async subscription(force = false): Promise<PushSubscription> {
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const { clave } = await this.key();
    let sub = await reg.pushManager.getSubscription();
    // Otra clave del servidor: hay que suscribirse de nuevo.
    if (sub && (force || bytesToB64(sub.options.applicationServerKey) !== clave)) {
      await sub.unsubscribe().catch(() => {});
      sub = null;
    }
    return sub ?? reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(clave) });
  }

  private async send(sub?: PushSubscription) {
    if (this.s.lat === null || this.s.lon === null) return;
    sub ??= await this.subscription();
    const r = await fetch('/api/push/alta', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sub: sub.toJSON(), lon: r2(this.s.lon), lat: r2(this.s.lat), prefs: this.s.prefs }),
    });
    const j = (await r.json().catch(() => ({}))) as { error?: string; nuevo?: boolean };
    if (!r.ok) throw new Error(j.error ?? 'El servidor no aceptó la suscripción');
    return j;
  }

  private async where(fresh: boolean) {
    const p = (!fresh && this.ctx.loc()) || (await this.ctx.locate());
    if (!p) throw new Error('Necesitamos tu ubicación para saber qué avisarte. Tocá «Mi ubicación» y permití el acceso.');
    this.s.lon = r2(p.lon);
    this.s.lat = r2(p.lat);
    this.s.place = await this.ctx.placeName(p).catch(() => null);
  }

  private async turnOn() {
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('Sin permiso para notificaciones no te podemos avisar.');
    await this.where(false);
    const j = await this.send();
    this.s.on = true;
    this.save();
    if (j?.nuevo) await this.test().catch(() => {});
    this.msg = 'Listo: te van a llegar los avisos aunque cierres la web.';
  }

  /** Para la bienvenida: ¿se pueden prender acá? 'instalar': en iPhone hay que agregarla a la pantalla de inicio. */
  static disponible(): 'si' | 'no' | 'instalar' {
    if (supported()) return 'si';
    return isIos() && !standalone() ? 'instalar' : 'no';
  }

  /** Prende los avisos (lo usa la bienvenida). Devuelve el error para mostrar, o null si salió bien. */
  async activar(): Promise<string | null> {
    try {
      await this.turnOn();
      this.paintBtn();
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }

  private async turnOff() {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await fetch('/api/push/baja', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
    this.s.on = false;
    this.s.lon = this.s.lat = null;
    this.s.place = null;
    this.save();
  }

  private async useHere() {
    await this.where(true);
    this.s.seguir = true;
    await this.send();
    this.save();
    this.msg = `Ahora los avisos son para ${this.s.place ?? 'donde estás'}.`;
  }

  private async test() {
    const sub = await this.subscription();
    const r = await fetch('/api/push/prueba', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!j.ok) throw new Error(j.error ?? 'No salió la de prueba');
    this.msg = 'Te mandamos una de prueba: tendría que llegarte en unos segundos.';
  }

  /** Al abrir la web: volver a mandar la suscripción (el servidor pudo perderla o cambiar de clave). */
  private async resync() {
    try {
      if (!supported() || Notification.permission !== 'granted') return;
      await this.send();
    } catch {
      /* se reintenta la próxima vez */
    }
  }
}
