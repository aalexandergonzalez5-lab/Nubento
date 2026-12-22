/** Baja los sondeos: la lista al entrar a la pestaña (y cada 10 min mientras se mira) y cada perfil al abrirlo. */
import type { PerfilResponse, SondeosResponse } from '../../shared/sondeos.ts';

const CADA_MS = 10 * 60_000;

export class SondeosDatos {
  data: SondeosResponse | null = null;
  error: string | null = null;
  private at = 0;
  private busy = false;
  private perfiles = new Map<string, { at: number; d: PerfilResponse | null; error: string | null; busy: boolean }>();
  private onChange: () => void;

  constructor(onChange: () => void) {
    this.onChange = onChange;
  }

  /** Se llama en cada dibujo con la pestaña abierta: pide solo si hace falta. */
  pedir() {
    if (this.busy || Date.now() - this.at < (this.data ? CADA_MS : 15_000)) return;
    this.busy = true;
    this.at = Date.now();
    void fetch('/api/sondeos', { cache: 'no-cache' })
      .then(async (r) => {
        if (r.status === 503) return void setTimeout(() => this.onChange(), 15_500);
        if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
        this.data = (await r.json()) as SondeosResponse;
        this.error = null;
      })
      .catch((e: Error) => (this.error = e.message))
      .finally(() => {
        this.busy = false;
        this.onChange();
      });
  }

  perfil(id: string, t: string) {
    const k = `${id}|${t}`, hit = this.perfiles.get(k);
    if (hit && (hit.busy || Date.now() - hit.at < (hit.error ? 15_000 : CADA_MS))) return hit;
    const st = { at: Date.now(), d: hit?.d ?? null, error: null as string | null, busy: true };
    this.perfiles.set(k, st);
    void fetch(`/api/sondeos/perfil?id=${id}&t=${encodeURIComponent(t)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
        st.d = (await r.json()) as PerfilResponse;
      })
      .catch((e: Error) => (st.error = e.message))
      .finally(() => {
        st.busy = false;
        this.onChange();
      });
    return st;
  }
}
