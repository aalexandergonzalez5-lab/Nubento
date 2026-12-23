/** Los avisos de cada hora de la barra de tiempo. Se piden recién cuando se mira para atrás. */
import { avisosA, type AvisosHistoria } from '../../shared/avisos-historia.ts';
import type { WarningFeature } from '../../shared/warnings.ts';

const CADA_MS = 5 * 60_000;

export class AvisosDe24h {
  private h: AvisosHistoria | null = null;
  private pedidoAt = 0;
  private pedido: Promise<void> | null = null;
  private onChange: () => void;
  private memo: { t: number; vivos: WarningFeature[]; h: AvisosHistoria | null; out: WarningFeature[] } | null = null;

  constructor(onChange: () => void) {
    this.onChange = onChange;
  }

  en(t: number, vivos: WarningFeature[]): WarningFeature[] {
    void this.traer();
    const m = this.memo;
    if (m && m.t === t && m.vivos === vivos && m.h === this.h) return m.out;
    const out = avisosA(t, vivos, this.h);
    this.memo = { t, vivos, h: this.h, out };
    return out;
  }

  /** ¿A esa hora puede faltar algún aviso? */
  falta = (t: number) => !this.h?.desde || t < this.h.desde;

  traer(): Promise<void> {
    if (this.pedido) return this.pedido;
    if (Date.now() - this.pedidoAt < CADA_MS) return Promise.resolve();
    this.pedidoAt = Date.now();
    return (this.pedido = (async () => {
      try {
        const r = await fetch('/api/avisos/historia');
        if (!r.ok) return;
        this.h = (await r.json()) as AvisosHistoria;
        this.onChange();
      } catch {
        this.pedidoAt = Date.now() - CADA_MS + 20_000;
      } finally {
        this.pedido = null;
      }
    })());
  }
}
