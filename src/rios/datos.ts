/** Baja la altura de los ríos: la lista cada 10 min con la página a la vista, y la curva de una estación al abrirla. */
import type { NinoResponse } from '../../shared/nino.ts';
import type { CurvaRio, DiasCurva, EstacionRio, RiosResponse } from '../../shared/rios.ts';

const CADA_MS = 10 * 60_000;

export class RiosDatos {
  data: RiosResponse | null = null;
  error: string | null = null;
  private curvas = new Map<string, { at: number; c: CurvaRio | null; error: string | null; busy: boolean }>();
  private timer: number | undefined;
  private onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
    document.addEventListener('visibilitychange', () => {
      clearTimeout(this.timer);
      if (!document.hidden) void this.tick();
    });
    // Primero lo urgente (mapa, avisos, lluvia); los ríos cambian en horas.
    this.timer = window.setTimeout(() => void this.tick(), 2500);
  }

  private async tick() {
    clearTimeout(this.timer);
    let next = CADA_MS;
    try {
      const r = await fetch('/api/rios', { cache: 'no-cache' });
      if (r.status === 503) next = 10_000;
      else if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
      else {
        this.data = (await r.json()) as RiosResponse;
        this.error = null;
        this.onChange();
      }
    } catch (e) {
      this.error = (e as Error).message;
      next = 60_000;
      this.onChange();
    }
    clearTimeout(this.timer);
    if (!document.hidden) this.timer = window.setTimeout(() => void this.tick(), next);
  }

  private n: { at: number; d: NinoResponse | null; error: boolean; busy: boolean } = { at: 0, d: null, error: false, busy: false };
  /** El Niño y las crecidas de antes: se baja recién al abrir esa parte. */
  nino(): { data: NinoResponse | null; error: boolean } {
    const n = this.n;
    if (!n.busy && Date.now() - n.at > (n.error ? 15_000 : n.d?.enso && n.d.puertos.every((p) => p.ahora) ? 3600_000 : 60_000)) {
      n.busy = true;
      void fetch('/api/rios/nino')
        .then(async (r) => {
          if (!r.ok) throw new Error(String(r.status));
          n.d = (await r.json()) as NinoResponse;
          n.error = false;
        })
        .catch(() => { n.error = true; setTimeout(() => this.onChange(), 16_000); })
        .finally(() => { n.at = Date.now(); n.busy = false; this.onChange(); });
    }
    return { data: n.d, error: n.error };
  }

  estacion(id: string | null): EstacionRio | null {
    return (id && this.data?.estaciones.find((e) => e.id === id)) || null;
  }

  /** Curva ya bajada (o null mientras carga). La DMH de Paraguay no publica curva. */
  curva(id: string, dias: DiasCurva = 10): { c: CurvaRio | null; error: string | null; busy: boolean } {
    const k = `${id}:${dias}`, hit = this.curvas.get(k);
    if (hit && (hit.busy || Date.now() - hit.at < CADA_MS)) return hit;
    const st = { at: Date.now(), c: hit?.c ?? null, error: null as string | null, busy: true };
    this.curvas.set(k, st);
    void fetch(`/api/rios/curva?id=${encodeURIComponent(id)}&dias=${dias}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
        st.c = (await r.json()) as CurvaRio;
      })
      .catch((e: Error) => (st.error = e.message))
      .finally(() => {
        st.busy = false;
        this.onChange();
      });
    return st;
  }
}
