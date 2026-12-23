/**
 * El mapa de riesgo de ayer contra lo que pasó. De cada día se guarda el primer mapa que se armó, sin tocarlo después (si no,
 * las corridas nuevas lo «corregirían»), y las tormentas severas que se vieron por satélite y rayos. Dura hasta que termina
 * el día siguiente y se borra solo.
 */
import { appendFile, mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { parteDe, type RiesgoAyerResponse, type RiesgoResponse, type SeveraVista } from '../shared/riesgo.ts';
import type { Nucleo } from './nucleos.ts';
import { distKm } from './push/reglas.ts';

const CADA_MS = 10 * 60_000;
/** La misma tormenta un rato después no es otra: se cuenta una vez cada tantos km. */
const JUNTAS_KM = 50;
const NUESTRO = /^(\d{4}-\d\d-\d\d)\.(json\.gz|jsonl)$/;
/** Fecha en hora argentina. */
const fechaDe = (t: number) => new Date(t - 3 * 3600_000).toISOString().slice(0, 10);

export class RiesgoHistoria {
  private dir: string;
  private ultima = 0;
  constructor(dir: string) {
    this.dir = dir;
  }

  /** El mapa de hoy, solo si todavía no hay uno guardado. */
  async guardar(json: string, now = Date.now()) {
    const r = JSON.parse(json) as RiesgoResponse;
    if (r.fecha !== fechaDe(now)) return;
    await mkdir(this.dir, { recursive: true });
    const z = await promisify(gzip)(JSON.stringify({ hecho: new Date(now).toISOString(), riesgo: r }));
    await writeFile(join(this.dir, `${r.fecha}.json.gz`), z, { flag: 'wx' }).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'EEXIST') throw e; });
  }

  /** Las severas de este momento, cada 10 minutos. */
  async ver(ns: Nucleo[], hora: number) {
    if (hora - this.ultima < CADA_MS) return;
    this.ultima = hora;
    const r2 = (x: number) => Math.round(x * 100) / 100, xs = ns.filter((n) => n.clase === 3).map((n) => JSON.stringify({ t: hora, lon: r2(n.lon), lat: r2(n.lat) } satisfies SeveraVista));
    if (!xs.length) return;
    await mkdir(this.dir, { recursive: true });
    await appendFile(join(this.dir, `${fechaDe(hora)}.jsonl`), `${xs.join('\n')}\n`);
  }

  /** Borra lo anterior a ayer. */
  async limpiar(now = Date.now()) {
    const ayer = fechaDe(now - 24 * 3600_000);
    for (const f of await readdir(this.dir).catch(() => [] as string[])) if ((NUESTRO.exec(f)?.[1] ?? ayer) < ayer) await unlink(join(this.dir, f)).catch(() => {});
  }

  /** null: de ayer no quedó mapa (el servidor es nuevo o estuvo apagado). */
  async ayer(now = Date.now()): Promise<RiesgoAyerResponse | null> {
    const f = join(this.dir, fechaDe(now - 24 * 3600_000)), z = await readFile(`${f}.json.gz`).catch(() => null);
    if (!z) return null;
    const vistas = (await readFile(`${f}.jsonl`, 'utf8').catch(() => '')).split('\n').flatMap((l) => { try { return l ? [JSON.parse(l) as SeveraVista] : []; } catch { return []; } });
    const severas: SeveraVista[] = [];
    for (const v of vistas) if (!severas.some((s) => parteDe(s.t) === parteDe(v.t) && distKm(s.lon, s.lat, v.lon, v.lat) < JUNTAS_KM)) severas.push(v);
    return { ...(JSON.parse(String(await promisify(gunzip)(z))) as Pick<RiesgoAyerResponse, 'hecho' | 'riesgo'>), severas };
  }
}
