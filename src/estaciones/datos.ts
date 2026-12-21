/** Baja las estaciones: las oficiales cada 5 min y las particulares del lugar que se mira de cerca. Nada si está apagado. */
import type { CercaResponse, EstacionMeteo, EstacionesResponse, HistorialEstacion, Periodo } from '../../shared/estaciones.ts';
import { VENCE_MS } from '../../shared/estaciones.ts';

const CADA_MS = 5 * 60_000;
const CERCA_MS = 15 * 60_000;
/** Mismos cuadros que el servidor: moverse adentro de uno no vuelve a pedir. */
const cuadro = (x: number) => (Math.round(x / 0.2) * 0.2).toFixed(1);

export class EstacionesDatos {
  data: EstacionesResponse | null = null;
  error: string | null = null;
  private on = false;
  private lugar: { lon: number; lat: number } | null = null;
  private particulares = new Map<string, EstacionMeteo>();
  private pedidos = new Map<string, number>();
  private timer: number | undefined;
  private espera: number | undefined;
  private ultima = 0;
  private bajando = false;
  private onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
    document.addEventListener('visibilitychange', () => this.programar());
  }

  mirar(on: boolean, lugar: { lon: number; lat: number } | null) {
    this.on = on;
    this.lugar = lugar;
    this.programar();
    clearTimeout(this.espera);
    // Un respiro: no se pide por cada lugar por el que se pasa al arrastrar.
    if (on && lugar) this.espera = window.setTimeout(() => void this.cerca(), 700);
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
        void this.cerca();
      }
    } catch (e) {
      this.error = (e as Error).message;
      next = 60_000;
      this.onChange();
    }
    this.bajando = false;
    this.programar(next);
  }

  private async cerca() {
    if (!this.on || !this.lugar || !this.data?.wu || document.hidden) return;
    const { lon, lat } = this.lugar;
    const k = `lat=${cuadro(lat)}&lon=${cuadro(lon)}`;
    if (Date.now() - (this.pedidos.get(k) ?? 0) < CERCA_MS) return;
    this.pedidos.set(k, Date.now());
    try {
      const r = await fetch(`/api/estaciones/cerca?${k}`);
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as CercaResponse;
      // Con el cupo lleno se vuelve a probar en unos minutos.
      if (j.cupo) this.pedidos.set(k, Date.now() - CERCA_MS + 3 * 60_000);
      for (const e of j.estaciones) this.particulares.set(e.id, e);
      this.onChange();
    } catch {
      // Son un agregado: sin ellas quedan las oficiales.
      this.pedidos.set(k, Date.now() - CERCA_MS + 60_000);
    }
  }

  todas(): EstacionMeteo[] {
    const now = Date.now();
    return [...(this.data?.estaciones ?? []), ...this.particulares.values()].filter((e) => now - Date.parse(e.t) < VENCE_MS);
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
    return (id && (this.particulares.get(id) ?? this.data?.estaciones.find((e) => e.id === id))) || null;
  }
}
