/** Suma las visitas (ver shared/estadisticas.ts). Se guardan solo cantidades por día, hasta 400 días. */
import { EQUIPOS, ORIGENES, PAISES, SECCIONES, diaAr, horaAr, type Cuenta, type DiaEst, type Estadisticas, type Visita } from '../shared/estadisticas.ts';
import { motivo, type TextFile } from './github-file.ts';

const ABIERTA_MS = 3 * 60_000, MAX_DIAS = 400, MAX_ABIERTAS = 20_000;
/** Freno contra alguien inflando los números. Alto a propósito: en Argentina mucha gente comparte la IP del celular. */
const FRENO_MS = 10 * 60_000, FRENO_N = 3000;

export function createEstadisticas(opts: { file: TextFile; now?: () => number; guardarMs?: number }) {
  const now = opts.now ?? Date.now;
  let dias: DiaEst[] = [];
  /** Las abiertas ahora: solo en memoria. */
  const abiertas = new Map<string, number>();
  let freno = new Map<string, number>(), frenoAt = 0;
  let leido = false;
  const ready = opts.file.read().then((t) => {
    if (t) dias = (JSON.parse(t) as { dias: DiaEst[] }).dias ?? [];
    leido = true;
  }).catch((e) => console.log(`estadísticas: no se pudieron leer, no se guardan para no pisarlas (${motivo(e)})`));
  let timer: ReturnType<typeof setTimeout> | null = null;
  const guardar = () => {
    if (timer || !leido) return;
    timer = setTimeout(() => {
      timer = null;
      opts.file.write(JSON.stringify({ dias }), 'estadísticas').catch((e) => console.log(`estadísticas: no se pudieron guardar (${motivo(e)})`));
    }, opts.guardarMs ?? 15_000);
    timer.unref?.();
  };
  const limpiar = (t: number) => { for (const [k, v] of abiertas) if (t - v > ABIERTA_MS) abiertas.delete(k); };
  const mas = (c: Cuenta, k: unknown, validos: Record<string, string>) => { if (typeof k === 'string' && Object.hasOwn(validos, k)) c[k] = (c[k] ?? 0) + 1; };

  return {
    ready,
    /** false: no se contó. */
    async visita(body: unknown, ip: string): Promise<boolean> {
      const v = (body ?? {}) as Visita, t = now();
      if (typeof v.t !== 'string' || !/^[a-z0-9]{8,20}$/.test(v.t)) return false;
      if (t - frenoAt > FRENO_MS) (freno = new Map()), (frenoAt = t);
      const n = (freno.get(ip) ?? 0) + 1;
      freno.set(ip, n);
      if (n > FRENO_N) return false;
      await ready;
      limpiar(t);
      if (abiertas.size < MAX_ABIERTAS) abiertas.set(v.t, t);
      const d = diaAr(t);
      let x = dias.at(-1);
      if (x?.d !== d) {
        x = { d, personas: 0, entradas: 0, semana: 0, mes: 0, nuevas: 0, pico: 0, horas: Array(24).fill(0) as number[], pais: {}, equipo: {}, origen: {}, usos: {} };
        dias.push(x);
        dias = dias.slice(-MAX_DIAS);
      }
      x.pico = Math.max(x.pico, abiertas.size);
      if (v.abre === true) x.entradas++, x.horas[horaAr(t)]++;
      if (v.dia === true) {
        x.personas++;
        if (v.semana === true) x.semana++;
        if (v.mes === true) x.mes++;
        if (v.nueva === true) x.nuevas++;
        mas(x.pais, v.pais, PAISES);
        mas(x.equipo, v.equipo, EQUIPOS);
        mas(x.origen, v.origen, ORIGENES);
      }
      if (Array.isArray(v.usos)) for (const u of new Set(v.usos.slice(0, 30))) mas(x.usos, u, SECCIONES);
      guardar();
      return true;
    },
    async ver(): Promise<Estadisticas> {
      await ready;
      limpiar(now());
      return { ahora: abiertas.size, dias };
    },
  };
}
