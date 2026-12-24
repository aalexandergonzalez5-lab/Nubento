/**
 * Altura del tope y espesor óptico de las nubes: productos ABI-L2-ACHAF y ABI-L2-CODF de NOAA (1,5 y 6,6 MB cada 10 min). Se
 * bajan solo mientras alguien mira el cielo en 3D; queda la imagen más nueva. Se leen en el proceso aparte (abi-proc.ts).
 */
import type { SourceStatus } from '../../../shared/warnings.ts';
import { errorText, fileTimes, listKeys, type GlmUpstream } from '../glm/index.ts';
import { NUBES_GRID } from './abi.ts';
import { origenes } from '../../../shared/paralaje.ts';
import { ABI_BUCKET, frameId, horaDe, type AbiReader } from './index.ts';

const MIN_REFRESH_MS = 60_000;
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export interface CampoNubes {
  /** Cuándo se vio esta zona (ms). */
  t: number;
  alto: Uint8Array;
  tau: Uint8Array;
}

export class SatNubes {
  private up: GlmUpstream;
  private read: { alto: AbiReader; espesor: AbiReader };
  private hay: (CampoNubes & { id: string }) | null = null;
  private ultimo = 0;
  private enCurso: Promise<void> | null = null;
  status: SourceStatus = {
    id: 'goes-nubes', label: 'NOAA GOES-19 · Altura y espesor de las nubes (ACHA y COD)', url: `${ABI_BUCKET}/index.html#ABI-L2-ACHAF/`,
    ok: false, lastSuccess: null, lastAttempt: null, error: null, items: 0, note: 'Se baja solo mientras alguien mira el cielo en 3D',
  };

  constructor(up: GlmUpstream, read: { alto: AbiReader; espesor: AbiReader }) {
    this.up = up;
    this.read = read;
  }

  refresh(now = Date.now()): Promise<void> {
    if (this.enCurso) return this.enCurso;
    if (now - this.ultimo < MIN_REFRESH_MS) return Promise.resolve();
    this.ultimo = now;
    this.enCurso = this.traer(now).finally(() => (this.enCurso = null));
    return this.enCurso;
  }

  private async claves(prod: string, now: number): Promise<Map<string, string>> {
    const horas = [0, 1].map((h) => { const d = new Date(now - h * 3_600_000); return `${prod}/${d.getUTCFullYear()}/${pad(Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000) + 1, 3)}/${pad(d.getUTCHours())}/OR_${prod}-M6`; });
    const xs = await Promise.all(horas.map((p) => this.up.text(`${ABI_BUCKET}/?list-type=2&prefix=${p}`)));
    return new Map(xs.flatMap(listKeys).filter((k) => fileTimes(k)).map((k) => [frameId(k), k]));
  }

  private async traer(now: number) {
    this.status.lastAttempt = new Date(now).toISOString();
    try {
      const [a, c] = await Promise.all([this.claves('ABI-L2-ACHAF', now), this.claves('ABI-L2-CODF', now)]);
      // La altura y el espesor tienen que ser de la misma imagen.
      const id = [...a.keys()].filter((k) => c.has(k)).sort().at(-1);
      if (!id) throw new Error('NOAA no publicó la altura de las nubes en las últimas 2 h');
      if (id !== this.hay?.id) {
        const t = horaDe(a.get(id)!), alto = await this.read.alto(`${ABI_BUCKET}/${a.get(id)}`, t), tau = await this.read.espesor(`${ABI_BUCKET}/${c.get(id)}`, t), n = NUBES_GRID.W * NUBES_GRID.H;
        if (alto.length !== n || tau.length !== n) throw new Error('archivo de nubes con otro tamaño');
        // Cada nube en su lugar: el satélite la ve corrida.
        const o = origenes(NUBES_GRID, Float32Array.from(alto, (c) => c / 10)), mover = (x: Uint8Array) => Uint8Array.from(o, (k) => x[k]);
        this.hay = { id, t, alto: mover(alto), tau: mover(tau) };
      }
      Object.assign(this.status, { ok: true, error: null, items: 1, lastSuccess: new Date().toISOString() });
    } catch (e) {
      this.status.ok = false;
      this.status.error = errorText(e);
    }
  }

  /** Lo último, si no es muy viejo. */
  actual(now = Date.now()): CampoNubes | null {
    return this.hay && now - this.hay.t < 60 * 60_000 ? this.hay : null;
  }
}
