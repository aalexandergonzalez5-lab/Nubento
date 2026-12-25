/** Pestaña «Climatología», arriba: El Niño, la oscilación antártica y la de Madden-Julian, y el botón del corredor de tornados. */
import { fuerzaMjo, type ClimaResponse } from '../../shared/clima.ts';
import { leerNino } from '../rios/nino.ts';
import { leer, type GrafClima } from './grafico-clima.ts';
import { aaoTema, diaDe, ensoTema, escalaRueda, grafCalor, grafDias, grafFuerza, grafIos, grafMeses, grafSemanas, mjoTema, nubeEn, resumen, type Tema } from './oscilaciones-texto.ts';

const TEMAS: [Tema, string][] = [['enso', 'El Niño'], ['aao', 'Antártica'], ['mjo', 'Madden-Julian'], ['tornados', 'Tornados']];

export class Oscilaciones {
  private host: HTMLElement;
  private alCambiar: (tornados: boolean) => void;
  private tema: Tema = 'enso';
  private d: ClimaResponse | null = null;
  private at = 0;
  private busy = false;
  private error = false;

  constructor(host: HTMLElement, alCambiar: (tornados: boolean) => void) {
    this.host = host;
    this.alCambiar = alCambiar;
    host.innerHTML = '<div class="oc-bt" role="group" aria-label="Qué mirar"></div><div class="oc-cu" aria-live="polite"></div>';
    host.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-mj="play"]')) return this.jugar();
      const t = (e.target as HTMLElement).closest<HTMLElement>('[data-ot]')?.dataset.ot as Tema | undefined;
      if (!t || t === this.tema) return;
      this.tema = t;
      this.pintar();
      this.alCambiar(t === 'tornados');
    });
    const lee = (e: PointerEvent) => {
      const s = (e.target as Element).closest<SVGSVGElement>('svg[data-oc], svg[data-nino-graf]');
      if (!s || !this.d) return;
      if (s.dataset.ninoGraf) leerNino(s, e.clientX, { data: { enso: this.d.enso, puertos: [] }, error: false, estaciones: [], puerto: '', now: Date.now() });
      else this.leer(s, e.clientX);
    };
    host.addEventListener('pointerdown', lee);
    host.addEventListener('pointermove', lee);
    this.pintar();
  }
  private graf(id: string): GrafClima | null {
    const d = this.d!;
    if (id === 'sem') return d.enso && grafSemanas(d.enso);
    if (id === 'cal' || id === 'ios') return d.pacifico && (id === 'cal' ? grafCalor(d.pacifico) : grafIos(d.pacifico));
    if (id === 'fue') return d.mjo && grafFuerza(d.mjo);
    return d.aao && (id === 'dia' ? grafDias(d.aao) : grafMeses(d.aao));
  }
  private leer(s: SVGSVGElement, x: number) {
    const g = this.graf(s.dataset.oc!), b = s.getBoundingClientRect();
    if (!g) return;
    const r = leer(g, (x - b.left) / b.width), c = s.querySelector('[data-oc-cur]')!;
    c.removeAttribute('hidden');
    c.setAttribute('d', r.d);
    this.host.querySelector(`[data-oc-lee="${g.id}"]`)!.innerHTML = r.html;
  }
  /** El recorrido de la MJO: la nube del mapa y el punto de la rueda se mueven juntos, unos 5 días por segundo. */
  private anima = 0;
  private jugar() {
    cancelAnimationFrame(this.anima);
    const m = this.d?.mjo, el = <T extends Element>(k: string) => this.host.querySelector<T>(`[data-mj="${k}"]`);
    if (!m) return;
    const x = [...m.antes, m.hoy], e = escalaRueda(m), t0 = performance.now(), nube = el<SVGGElement>('nube'), punto = el<SVGCircleElement>('punto'), t = el('t'), dia = el('dia');
    const paso = (ahora: number) => {
      if (!nube?.isConnected || !punto || !t || !dia) return;
      const q = Math.min(x.length - 1, Math.max(0, (ahora - t0) / 190)), k = Math.min(x.length - 2, Math.floor(q)), f = q - k, fin = q >= x.length - 1;
      const p = { x: x[k].x + (x[k + 1].x - x[k].x) * f, y: x[k].y + (x[k + 1].y - x[k].y) * f }, n = nubeEn(p);
      nube.setAttribute('transform', n.x);
      nube.style.fillOpacity = String(n.op);
      for (const c of nube.querySelectorAll('ellipse')) { c.setAttribute('rx', (n.r * 1.5).toFixed(1)); c.setAttribute('ry', n.r.toFixed(1)); }
      punto.setAttribute('transform', `translate(${(p.x * e).toFixed(1)} ${(-p.y * e).toFixed(1)})`);
      t.textContent = fin ? 'Hoy' : '';
      dia.textContent = `${diaDe(x[Math.round(q)].dia)}${fuerzaMjo(p) < 1 ? ' · débil' : ' · fuerte'}`;
      if (!fin) this.anima = requestAnimationFrame(paso);
    };
    this.anima = requestAnimationFrame(paso);
  }
  ver() {
    if (this.busy || Date.now() - this.at < 30 * 60_000) return;
    this.busy = true;
    void fetch('/api/clima')
      .then(async (r) => {
        if (!r.ok) throw new Error('clima');
        this.d = (await r.json()) as ClimaResponse;
        this.at = Date.now();
        this.error = false;
      })
      .catch(() => { this.error = true; })
      .finally(() => { this.busy = false; this.pintar(); });
  }
  private pintar() {
    const r = resumen(this.error && !this.d ? { enso: null, pacifico: null, chances: null, aao: null, mjo: null } : this.d), now = Date.now(), d = this.d;
    this.host.querySelector('.oc-bt')!.innerHTML = TEMAS.map(([t, n]) => `<button type="button" data-ot="${t}" aria-pressed="${t === this.tema}"><b>${n}</b><span>${r[t]}</span></button>`).join('');
    this.host.querySelector('.oc-cu')!.innerHTML = this.tema === 'tornados' ? '' : !d ? `<p class="ini-sub">${this.error ? 'No se pudieron cargar los datos. Salí y volvé a entrar para probar de nuevo.' : 'Cargando…'}</p>` : this.tema === 'enso' ? ensoTema(d) : this.tema === 'aao' ? aaoTema(d.aao, now) : mjoTema(d.mjo, now, d.enso?.que === 'El Niño');
  }
}
