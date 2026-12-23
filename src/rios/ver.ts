/** Qué muestran los ríos en el mapa: cada dato con su color, su número y cómo se lee. */
import { esActual, esRioDeLaPlata, type EstacionRio } from '../../shared/rios.ts';
import { esc } from '../ui/panel.ts';

/** Colores del estado oficial. */
export const RIO_COLORES = { normal: '#2f8fd8', atencion: '#facc15', alerta: '#f97316', evacuacion: '#dc2626', sin: '#94a3b8' } as const;
export const rioColor = (e: EstacionRio['estado']) => (e === null ? RIO_COLORES.sin : [RIO_COLORES.normal, RIO_COLORES.atencion, RIO_COLORES.alerta, RIO_COLORES.evacuacion][e]);

export interface VistaRio {
  id: string;
  boton: string;
  nombre: string;
  guia: string;
  /** Valor que se colorea; null: esa estación no lo tiene y no se dibuja. */
  de(e: EstacionRio, now: number): number | null;
  /** [desde, color, qué quiere decir] */
  escala: [number, string, string][];
  tx(v: number): string;
  /** Lo que más importa: el valor más alto (1), el más bajo (-1) o el que más se aparta de cero (0). */
  gana: 1 | -1 | 0;
  calc?: boolean;
  nota?: string;
}

const m = (v: number) => (Math.abs(v) >= 1 ? `${Math.abs(v).toFixed(1).replace('.', ',')} m` : `${Math.round(Math.abs(v) * 100)} cm`);
const signo = (v: number) => (Math.abs(v) < 0.005 ? '0 cm' : `${v > 0 ? '+' : '−'}${m(v)}`);
/** Días que faltan si sigue subiendo igual que en las últimas 24 h; null si no sube, ya llegó o es la costa del Plata. */
export function diasHastaAlerta(e: EstacionRio, now: number): number | null {
  if (e.h === null || e.alerta === null || e.h >= e.alerta || !esActual(e, now) || esRioDeLaPlata(e)) return null;
  // Si el INA tiene pronóstico, vale el suyo.
  if (e.pr) return e.pr.alerta ? Math.max(0, (Date.parse(e.pr.alerta) - now) / 86400_000) : null;
  if (e.d24 === null || e.d24 < 0.03) return null;
  const d = (e.alerta - e.h) / e.d24;
  return d <= 10 ? d : null;
}

const SUBE: [number, string, string][] = [[-99, '#1e40af', 'Baja mucho'], [-0.5, '#60a5fa', 'Baja'], [-0.05, '#cbd5e1', 'Casi igual'], [0.05, '#fdba74', 'Sube'], [0.3, '#ea580c', 'Sube mucho'], [1, '#991b1b', 'Crece muy rápido']];

export const VISTAS_RIO: VistaRio[] = [
  { id: 'estado', boton: 'Estado', nombre: 'Estado oficial', guia: 'Cómo está cada puerto contra sus propios niveles de alerta y evacuación. En gris, los que no tienen niveles publicados.', de: (e) => e.estado ?? -1, escala: [], tx: () => '', gana: 1 },
  { id: 'd24', boton: 'En 24 h', nombre: 'Cuánto cambió en 24 h', guia: 'Dónde viene creciendo y dónde ya baja. Una crecida se ve primero río arriba y después va llegando a los puertos de abajo.', de: (e, now) => (esActual(e, now) && !esRioDeLaPlata(e) ? e.d24 : null), escala: SUBE, tx: signo, gana: 0, nota: 'Sin el Río de la Plata: ahí sube y baja con la marea. Los sensores automáticos pueden tener errores.' },
  { id: 'd3', boton: 'En 3 h', nombre: 'Cuánto cambió en 3 h', guia: 'Para arroyos y ríos de sierra, que crecen en minutos. Si acá sube y llovió fuerte arriba, alejate de la orilla.', de: (e, now) => (e.t && now - Date.parse(e.t) < 6 * 3600_000 && !esRioDeLaPlata(e) ? (e.d3 ?? null) : null), escala: SUBE, tx: signo, gana: 0, nota: 'Solo las automáticas del INA, que llegan con 1 o 2 horas de demora: no sirve como aviso de crecida repentina.' },
  { id: 'falta', boton: 'Para la alerta', nombre: 'Cuánto falta para la alerta', guia: 'La altura no se compara entre puertos, pero esto sí: cuánto le falta a cada uno para su nivel de alerta, o cuánto se pasó.', de: (e, now) => (esActual(e, now) && e.h !== null && e.alerta !== null ? e.h - e.alerta : null), escala: [[-99, '#1d4ed8', 'Faltan más de 3 m'], [-3, '#60a5fa', 'De 1 a 3 m'], [-1, '#fde047', 'Menos de 1 m'], [-0.3, '#fb923c', 'Menos de 30 cm'], [0, '#dc2626', 'Pasó la alerta'], [1, '#7f1d1d', 'Pasó por más de 1 m']], tx: (v) => (v >= 0 ? `+${m(v)}` : `faltan ${m(v)}`), gana: 1, calc: true },
  { id: 'dias', boton: 'Cuándo llegaría', nombre: 'Cuándo llegaría a la alerta', guia: 'Los que hoy están abajo de la alerta y van hacia ahí. Usa el pronóstico del INA y, donde no hay, lo que subió en 24 h.', de: diasHastaAlerta, escala: [[0, '#dc2626', 'En un día'], [1, '#fb923c', 'En 1 a 3 días'], [3, '#fde047', 'En 3 a 7 días'], [7, '#60a5fa', 'Más de 7 días']], tx: (v) => (v < 1 ? 'hoy o mañana' : `${Math.round(v)} ${Math.round(v) === 1 ? 'día' : 'días'}`), gana: -1, calc: true, nota: 'Sin pronóstico del INA es una cuenta simple, como si subiera siempre igual: puede frenarse o acelerarse.' },
  { id: 'pico', boton: 'Pronóstico', nombre: 'Hasta cuánto subiría', guia: 'Diferencia entre la altura de hoy y la más alta que pronostica el INA para los próximos días.', de: (e, now) => (e.pr && e.h !== null && esActual(e, now) ? e.pr.max - e.h : null), escala: [[-99, '#60a5fa', 'Bajaría'], [-0.05, '#cbd5e1', 'Casi igual'], [0.05, '#fdba74', 'Subiría'], [0.3, '#ea580c', 'Más de 30 cm'], [1, '#991b1b', 'Más de 1 m']], tx: signo, gana: 1, nota: 'El INA pronostica unos pocos puertos, casi todos del Paraná y el Plata.' },
  { id: 'lluvia', boton: 'Lluvia cerca', nombre: 'Lluvia cerca en 72 h', guia: 'Lo más que midió un pluviómetro a menos de 50 km en tres días. Mucha lluvia con el río todavía quieto: la crecida puede venir en camino.', de: (e) => e.mm72 ?? null, escala: [[0, '#e2e8f0', 'Casi nada'], [10, '#7dd3fc', 'Desde 10 mm'], [30, '#2563eb', 'Desde 30 mm'], [60, '#a21caf', 'Desde 60 mm'], [100, '#dc2626', 'Desde 100 mm']], tx: (v) => `${Math.round(v)} mm`, gana: 1, calc: true, nota: 'Cerca no siempre es la misma cuenca. Pluviómetros de la Red Hidrológica Nacional y de INUMET.' },
];
export const vistaRio = (id: string): VistaRio => VISTAS_RIO.find((v) => v.id === id) ?? VISTAS_RIO[0];
const tramo = (v: number, x: VistaRio) => {
  let i = x.escala.length - 1;
  while (i > 0 && v < x.escala[i][0]) i--;
  return i;
};
export const colorVista = (e: EstacionRio, v: number, x: VistaRio) => (x.id === 'estado' ? rioColor(e.estado) : x.escala[tramo(v, x)][1]);
/** Qué se dibuja arriba y desde lejos: 0 (poco) a 3 (lo que más importa). */
export function peso(e: EstacionRio, v: number, x: VistaRio): number {
  if (x.id === 'estado') return e.estado ?? 0;
  if (x.gana === 0) return Math.abs(v) >= 0.5 ? 3 : Math.abs(v) >= 0.15 ? 2 : Math.abs(v) >= 0.05 ? 1 : 0;
  const i = tramo(v, x), n = x.escala.length - 1;
  return Math.round(((x.gana === 1 ? i : n - i) / n) * 3);
}

/** Botones, explicación y referencias de lo que se ve en el mapa. */
export function verRiosHtml(id: string, es: EstacionRio[], now: number): string {
  const x = vistaRio(id), vs = es.flatMap((e) => (e.lat === null ? [] : [x.de(e, now)])).filter((v): v is number => v !== null);
  const n = x.escala.map(() => 0);
  if (x.escala.length) for (const v of vs) n[tramo(v, x)]++;
  const refs: [string, string, number][] = x.id === 'estado'
    ? ([[3, 'Evacuación'], [2, 'Alerta'], [1, 'Atención'], [0, 'Normal'], [-1, 'Sin nivel']] as const).map(([k, l]) => [rioColor(k < 0 ? null : (k as 0 | 1 | 2 | 3)), l, vs.filter((v) => v === k).length])
    : x.escala.map(([, c, l], i) => [c, l, n[i]]);
  const max = Math.max(1, ...refs.map((r) => r[2]));
  return `<section class="rv"><h3 class="rio-h">Qué ver en el mapa</h3>
    <div class="ev-c" role="group" aria-label="Qué muestran los ríos">${VISTAS_RIO.map((v) => `<button type="button" data-rv="${v.id}" aria-pressed="${v.id === x.id}">${v.boton}</button>`).join('')}</div>
    <p class="ev-q"><b>${x.nombre}${x.calc ? ' (calculado)' : ''}.</b> ${x.guia}</p>
    ${vs.length ? `<ul class="rv-l">${refs.map(([c, l, k]) => `<li><span>${esc(l)}</span><i style="--w:${((k / max) * 100).toFixed(0)}%;background:${c}"></i><b>${k}</b></li>`).join('')}</ul>` : '<p class="muted small">Ahora ninguna estación entra en este mapa.</p>'}
    ${x.nota ? `<p class="muted small">${x.nota}</p>` : ''}</section>`;
}
