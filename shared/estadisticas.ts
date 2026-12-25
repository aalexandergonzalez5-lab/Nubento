/**
 * Cuánta gente usa Nubento, sin guardar a nadie: ni IP, ni cookie, ni ubicación, ni un número que identifique. El navegador recuerda
 * qué día vino por última vez y avisa «es mi primera vez en el día / la semana / el mes»; el servidor solo suma.
 */
export const SECCIONES: Record<string, string> = {
  ahora: 'Inicio', severo: 'Tiempo severo', dias: 'Pronóstico por días', tops: 'Tops', cielo: 'Sol y Luna', clima: 'Climatología',
  mapa: 'Mapa', satelite: 'Satélite', lluvia: 'Seguimiento de tormentas', rayos: 'Rayos', alertas: 'Alertas y ACP', sinoptica: 'Frentes', rios: 'Ríos',
  estaciones: 'Estaciones', sondeos: 'Sondeos', nubi: 'Nubi', analisis: 'Lápiz y medir', tresd: 'Nubes 3D y cámara', descargas: 'Fotos y videos bajados',
};
export const PAISES: Record<string, string> = { AR: 'Argentina', CL: 'Chile', UY: 'Uruguay', PY: 'Paraguay', BR: 'Brasil', otro: 'Otro' };
export const EQUIPOS: Record<string, string> = { celu: 'Celular', compu: 'Compu', app: 'Instalada en el celu o la compu' };
export const ORIGENES: Record<string, string> = { directo: 'Directo o por un mensaje', buscador: 'Buscador', instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', x: 'X', tiktok: 'TikTok', youtube: 'YouTube', otra: 'Otra web' };

/** Lo que manda el navegador a POST /api/visita. */
export interface Visita {
  /** Al azar, uno por pestaña: solo para contar cuántas hay abiertas ahora. No se guarda. */
  t: string;
  abre?: boolean;
  /** Primera vez en el día, la semana (de lunes a domingo), el mes, o desde siempre. */
  dia?: boolean; semana?: boolean; mes?: boolean; nueva?: boolean;
  pais?: string; equipo?: string; origen?: string;
  /** Secciones que abrió hoy por primera vez. */
  usos?: string[];
}
export type Cuenta = Record<string, number>;
export interface DiaEst {
  /** «2026-12-25», hora argentina. */
  d: string;
  personas: number; entradas: number; semana: number; mes: number; nuevas: number;
  /** Más gente a la vez. */
  pico: number;
  horas: number[];
  pais: Cuenta; equipo: Cuenta; origen: Cuenta; usos: Cuenta;
}
/** GET /api/priv/estadisticas */
export interface Estadisticas { ahora: number; dias: DiaEst[] }

const AR = 3 * 3600_000, DIA = 86400_000;
export const diaAr = (t: number) => new Date(t - AR).toISOString().slice(0, 10);
export const horaAr = (t: number) => new Date(t - AR).getUTCHours();
/** El lunes de la semana de ese día. */
export const lunes = (d: string) => { const t = Date.parse(`${d}T00:00Z`); return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * DIA).toISOString().slice(0, 10); };
/** Qué es nuevo hoy para un navegador que vino por última vez el día `antes` (null: nunca). */
export const primeraVez = (antes: string | null, hoy: string) => ({ dia: antes !== hoy, semana: !antes || lunes(antes) !== lunes(hoy), mes: antes?.slice(0, 7) !== hoy.slice(0, 7) });
/** Personas distintas de la semana y del mes de `hoy`, y suma de lo demás en los últimos `n` días. */
export function resumir(dias: DiaEst[], hoy: string, n: number) {
  const lun = lunes(hoy), desde = new Date(Date.parse(`${hoy}T00:00Z`) - (n - 1) * DIA).toISOString().slice(0, 10), en = dias.filter((x) => x.d >= desde && x.d <= hoy);
  const suma = (xs: DiaEst[], k: 'personas' | 'entradas' | 'semana' | 'mes' | 'nuevas') => xs.reduce((s, x) => s + x[k], 0);
  const juntar = (k: 'pais' | 'equipo' | 'origen' | 'usos') => { const o: Cuenta = {}; for (const x of en) for (const [q, v] of Object.entries(x[k])) o[q] = (o[q] ?? 0) + v; return Object.entries(o).sort((a, b) => b[1] - a[1]); };
  return {
    hoy: dias.find((x) => x.d === hoy)?.personas ?? 0,
    semana: suma(dias.filter((x) => x.d >= lun && x.d <= hoy), 'semana'), mes: suma(dias.filter((x) => x.d.slice(0, 7) === hoy.slice(0, 7)), 'mes'),
    personasDia: suma(en, 'personas'), entradas: suma(en, 'entradas'), nuevas: suma(en, 'nuevas'), pico: Math.max(0, ...en.map((x) => x.pico)),
    horas: Array.from({ length: 24 }, (_, h) => en.reduce((s, x) => s + (x.horas[h] ?? 0), 0)),
    /** Uno por día, con los días vacíos en cero. */
    serie: Array.from({ length: n }, (_, i) => { const d = new Date(Date.parse(`${desde}T00:00Z`) + i * DIA).toISOString().slice(0, 10), x = dias.find((y) => y.d === d); return { d, personas: x?.personas ?? 0, entradas: x?.entradas ?? 0, nuevas: x?.nuevas ?? 0 }; }),
    pais: juntar('pais'), equipo: juntar('equipo'), origen: juntar('origen'), usos: juntar('usos'),
  };
}
