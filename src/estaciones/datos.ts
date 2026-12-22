/** Baja las estaciones: cada 5 min. Nada si está apagado. */
import type { EstacionMeteo, EstacionesResponse, HistorialEstacion, Periodo } from '../../shared/estaciones.ts';
import { VENCE_MS } from '../../shared/estaciones.ts';

const CADA_MS = 5 * 60_000;

export class EstacionesDatos {
  data: EstacionesResponse | null = null;
  error: string | null = null;
  private on = false;
  private timer: number | undefined;
  private ultima = 0;
  private bajando = false;
  private onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
    document.addEventListener('visibilitychange', () => this.programar());
  }

  mirar(on: boolean) {
    this.on = on;
    this.programar();
  }

  private programar(ms = Math.max(0, this.ultima + CADA_MS - Date.now())) {
    clearTimeout(this.timer);
    if (this.on && !document.hidden) this.timer = window.setTimeout(() => void this.tick(), ms);
  }

  private async tick() {
    if (this.bajando) return;
    this.bajando = true;
    let next = CADA_MS;
    try {
      const r = await fetch('/api/estaciones', { cache: 'no-cache' });
      if (r.status === 503) next = 6000;
      else if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
      else {
        this.data = (await r.json()) as EstacionesResponse;
        this.error = null;
        this.ultima = Date.now();
        this.onChange();
      }
    } catch (e) {
      this.error = (e as Error).message;
      next = 60_000;
      this.onChange();
    }
    this.bajando = false;
    this.programar(next);
  }

  todas(): EstacionMeteo[] {
    const now = Date.now();
    return (this.data?.estaciones ?? []).filter((e) => now - Date.parse(e.t) < VENCE_MS);
  }
  /** Historial, guardado 10 min para ir y volver entre períodos sin esperar. */
  private historiales = new Map<string, { at: number; p: Promise<HistorialEstacion> }>();
  historial(id: string, dias: Periodo): Promise<HistorialEstacion> {
    const k = `${id}:${dias}`;
    const c = this.historiales.get(k);
    if (c && Date.now() - c.at < 10 * 60_000) return c.p;
    const p = fetch(`/api/estaciones/historial?id=${encodeURIComponent(id)}&dias=${dias}`).then(async (r) => {
      const j = (await r.json().catch(() => ({}))) as HistorialEstacion & { error?: string };
      if (!r.ok) throw new Error(j.error ?? `el servidor respondió ${r.status}`);
      return j;
    });
    p.catch(() => this.historiales.delete(k));
    this.historiales.set(k, { at: Date.now(), p });
    return p;
  }
  una(id: string | null): EstacionMeteo | null {
    return (id && this.data?.estaciones.find((e) => e.id === id)) || null;
  }
}
