/** Pestaña Ríos, «Tops»: cómo está cada río de un vistazo y los rankings, en barras. */
import { alDia, esRioDeLaPlata, type EstacionRio } from '../../shared/rios.ts';
import { esc } from '../ui/panel.ts';
import { PAISES } from '../warnings/logic.ts';
import { colorVista, RIO_COLORES, vistaRio } from './ver.ts';

export interface DatoRio {
  id: string;
  nombre: string;
  corto: string;
  vista: string;
  de(v: number): boolean;
  menor?: boolean;
  que: string;
}
export const DATOS_RIO: DatoRio[] = [
  { id: 'crece', nombre: 'Los que más crecieron', corto: 'Más creció', vista: 'd24', de: (v) => v >= 0.01, que: 'En 24 horas. Sin el Río de la Plata (marea) ni los sensores que saltan.' },
  { id: 'baja', nombre: 'Los que más bajaron', corto: 'Más bajó', vista: 'd24', menor: true, de: (v) => v <= -0.01, que: 'En 24 horas. Sin el Río de la Plata (marea) ni los sensores que saltan.' },
  { id: 'pasado', nombre: 'Los más pasados de la alerta', corto: 'Más pasado de la alerta', vista: 'falta', de: (v) => v >= 0, que: 'Cuánto está cada puerto por arriba de su nivel de alerta oficial.' },
  { id: 'pico', nombre: 'Los que más van a subir', corto: 'Más va a subir', vista: 'pico', de: (v) => v >= 0.01, que: 'Pronóstico del INA para los próximos días. Lo hace para pocos puertos.' },
  { id: 'cerca', nombre: 'Los que están por llegar', corto: 'Por llegar a la alerta', vista: 'falta', de: (v) => v < 0, que: 'Los que están abajo de su nivel de alerta, del más cercano al más lejano.' },
  { id: 'lluvia', nombre: 'Donde más llovió cerca', corto: 'Lluvia cerca', vista: 'lluvia', de: (v) => v > 0, que: 'El pluviómetro que más sumó en 72 h a menos de 50 km. Puede ser de otra cuenca.' },
];
export function rankRio(es: EstacionRio[], d: DatoRio, now: number): { e: EstacionRio; v: number }[] {
  const x = vistaRio(d.vista);
  return es.flatMap((e) => { const v = x.de(e, now); return v !== null && d.de(v) ? [{ e, v }] : []; }).sort((a, b) => (a.v - b.v) * (d.menor ? 1 : -1));
}

const GRANDES = ['Paraná', 'Paraguay', 'Uruguay'];
const ESTADOS: [string, string][] = [['Normal', RIO_COLORES.normal], ['Atención', RIO_COLORES.atencion], ['Alerta', RIO_COLORES.alerta], ['Evacuación', RIO_COLORES.evacuacion]];

/** Por río: cuántas estaciones hay en cada estado y para dónde va. */
function vistazo(es: EstacionRio[]): string {
  const filas = [...GRANDES, 'El resto'].flatMap((r) => {
    const xs = es.filter((e) => e.estado !== null && (r === 'El resto' ? !GRANDES.includes(e.rio) : e.rio === r));
    if (!xs.length) return [];
    const n = [0, 1, 2, 3].map((k) => xs.filter((e) => e.estado === k).length), mov = xs.filter((e) => !esRioDeLaPlata(e)), suben = mov.filter((e) => (e.d24 ?? 0) >= 0.05).length, bajan = mov.filter((e) => (e.d24 ?? 0) <= -0.05).length;
    return `<li><span><b>${r}</b><small>${xs.length} ${xs.length === 1 ? 'estación' : 'estaciones'}</small></span><i class="rt-b" role="img" aria-label="${n.map((c, k) => (c ? `${c} en ${ESTADOS[k][0].toLowerCase()}` : '')).filter(Boolean).join(', ')}">${n.map((c, k) => (c ? `<b style="flex:${c};background:${ESTADOS[k][1]}">${c / xs.length >= 0.09 ? c : ''}</b>` : '')).join('')}</i><small>En 24 h: ▲ sube en ${suben} · ▼ baja en ${bajan}</small></li>`;
  });
  const hay = ESTADOS.filter((_, k) => es.some((e) => e.estado === k));
  return `<h3 class="rio-h">Cómo está cada río</h3><ul class="rt-v">${filas.join('')}</ul><p class="rt-l">${hay.map(([t, c]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}</p>`;
}

export function topsRioHtml(todas: EstacionRio[], pide: string, tope: number, now: number): string {
  const es = todas.filter((e) => alDia(e, now)), hay = DATOS_RIO.map((d) => ({ d, xs: rankRio(es, d, now) })).filter((q) => q.xs.length);
  if (!hay.length) return '<p class="empty-msg muted">Ahora no hay mediciones para armar los tops.</p>';
  const act = hay.find((q) => q.d.id === pide) ?? hay[0], x = vistaRio(act.d.vista), ver = act.xs.slice(0, tope > 30 ? 30 : 10);
  // Uno muy pasado aplastaría al resto: la barra se corta y el número dice cuánto es.
  const abs = ver.map((q) => Math.abs(q.v)).sort((a, b) => a - b), mayor = Math.min(abs.at(-1)!, 3 * abs[Math.floor(abs.length / 2)]);
  return `${vistazo(es)}
  <h3 class="rio-h">Tops de ahora</h3>
  <div class="ev-c" role="group" aria-label="Qué ranking">${hay.map((q) => `<button type="button" data-rtop="${q.d.id}" aria-pressed="${q === act}">${q.d.corto}</button>`).join('')}</div>
  <ol class="rt-t">${ver.map(({ e, v }, i) => `<li><button type="button" data-rio="${esc(e.id)}"><em>${i + 1}</em><span><b>${esc(e.nombre)}</b><small>${PAISES[e.pais].bandera} ${esc(e.rio || PAISES[e.pais].nombre)}</small></span><strong>${x.tx(v)}</strong><i><u style="width:${Math.max(2, Math.min(100, (Math.abs(v) / mayor) * 100)).toFixed(1)}%;background:${colorVista(e, v, x)}"></u></i></button></li>`).join('')}</ol>
  ${act.xs.length > 10 && tope <= 30 ? `<button type="button" class="mh-more" data-rio-mas>Ver ${Math.min(30, act.xs.length)}</button>` : ''}
  <p class="muted small">${act.d.que}</p>`;
}
