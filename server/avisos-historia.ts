/**
 * Historial de avisos (24 h): cuándo apareció cada uno y cuándo dejó de estar. Un solo archivo comprimido en
 * NUBENTO_DATOS/historia, que se reescribe cuando algo cambia.
 *
 * El comienzo es la hora de emisión que informa el organismo. El final es el vencimiento o, si lo retiraron o cambiaron
 * antes, la emisión que lo reemplazó o el momento en que faltó en la lista. Una lista que no se pudo leer no cierra nada.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import type { AvisosHistoria } from '../shared/avisos-historia.ts';
import type { WarningFeature } from '../shared/warnings.ts';
import { featureKey } from './providers/smn/respaldo.ts';

const HORAS_MS = 25 * 3_600_000;
/** Cada cuánto se guarda «hasta acá estaban» aunque nada cambie (por si se apaga el servidor). */
const VISTO_MS = 10 * 60_000;

interface Anotado {
  f: WarningFeature;
  fuente: string;
  desde: number;
  /** null: sigue publicado. */
  hasta: number | null;
}

export class HistoriaAvisos {
  private file: string;
  private xs = new Map<string, Anotado>();
  private inicio = 0;
  /** Última lectura buena de cada fuente. */
  private visto: Record<string, number> = {};
  private guardado = 0;
  private cola: Promise<void> = Promise.resolve();
  readonly lista: Promise<void>;

  constructor(file: string) {
    this.file = file;
    this.lista = this.cargar().catch(() => undefined);
  }

  private async cargar() {
    const d = JSON.parse(String(await promisify(gunzip)(await readFile(this.file)))) as { inicio: number; visto: Record<string, number>; xs: [string, Anotado][] };
    this.xs = new Map(d.xs);
    this.inicio = d.inicio;
    this.visto = d.visto;
  }

  /** Anota lo que publica una fuente ahora. `entera`: se leyó completa (si no, lo que falta puede ser una falla). */
  async anotar(fuente: string, fs: WarningFeature[], entera: boolean, now = Date.now()) {
    await this.lista;
    // Si estuvo todo apagado más de una hora, de ese rato no se sabe: el registro completo empieza de nuevo.
    if (!this.inicio || now - Math.max(0, ...Object.values(this.visto)) > 3_600_000) this.inicio = now;
    let cambio = false;
    const ahora = new Set<string>(), nuevas: number[] = [], ids = new Map<string, Anotado>();
    for (const a of this.xs.values()) if (a.fuente === fuente) ids.set(a.f.properties.id, a);
    for (const f of fs) {
      if (Date.parse(f.properties.expires ?? '') < now - HORAS_MS) continue;
      const k = createHash('sha1').update(`${fuente}|${featureKey(f)}`).digest('base64url');
      ahora.add(k);
      const a = this.xs.get(k);
      if (a) {
        // El mismo aviso en una emisión nueva: sigue desde que salió la primera.
        if (a.hasta !== null || a.f.properties.id !== f.properties.id) cambio = true;
        a.f = f;
        a.hasta = null;
        continue;
      }
      const sent = Date.parse(f.properties.sent);
      // Mismo aviso con otro contenido: el cambio se vio ahora.
      const desde = ids.has(f.properties.id) || !Number.isFinite(sent) ? now : Math.min(sent, now);
      nuevas.push(desde);
      this.xs.set(k, { f, fuente, desde, hasta: null });
      cambio = true;
    }
    if (entera) {
      for (const [k, a] of this.xs) {
        if (a.fuente !== fuente || a.hasta !== null || ahora.has(k)) continue;
        // Las alertas salen por tandas: la vieja termina cuando se emitió la nueva, no cuando la vimos.
        const relevo = a.f.properties.kind === 'alerta' ? nuevas.filter((t) => t > a.desde) : [];
        a.hasta = Math.min(now, ...relevo);
        cambio = true;
      }
      this.visto[fuente] = now;
    }
    for (const [k, a] of this.xs)
      // Una fuente que hace más de un día que no contesta: sus avisos sin vencimiento no pueden quedar para siempre.
      if (this.fin(a) < now - HORAS_MS || (a.fuente !== fuente && !a.f.properties.expires && (this.visto[a.fuente] ?? a.desde) < now - HORAS_MS)) {
        this.xs.delete(k);
        cambio = true;
      }
    if (cambio || now - this.guardado > VISTO_MS) this.guardar(now);
  }

  private fin = (a: Anotado) => Math.min(a.hasta ?? Infinity, a.f.properties.expires ? Date.parse(a.f.properties.expires) : Infinity);

  private guardar(now: number) {
    this.guardado = now;
    this.cola = this.cola.then(async () => {
      try {
        const z = await promisify(gzip)(JSON.stringify({ inicio: this.inicio, visto: this.visto, xs: [...this.xs] }));
        await mkdir(dirname(this.file), { recursive: true });
        await writeFile(`${this.file}.tmp`, z);
        await rename(`${this.file}.tmp`, this.file);
      } catch {
        /* sin disco: queda en memoria */
      }
    });
  }
  /** Espera a que termine de escribirse. */
  escrito = () => this.cola;

  datos(now = Date.now()): AvisosHistoria {
    const out: AvisosHistoria = { desde: this.inicio, cerrados: [], vivos: {} };
    for (const a of this.xs.values()) {
      const hasta = this.fin(a), id = a.f.properties.id;
      if (hasta <= now) {
        if (hasta > a.desde) out.cerrados.push({ f: a.f, desde: a.desde, hasta });
      } else if (a.desde !== Date.parse(a.f.properties.sent)) out.vivos[id] = a.desde;
    }
    return out;
  }
}
