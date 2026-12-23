/** El río entero, puerto por puerto: cuánto está cada uno por arriba o por abajo de su nivel de alerta. */
import { esActual, type EstacionRio } from '../../shared/rios.ts';
import { esc } from '../ui/panel.ts';

export const RIOS_PERFIL = ['Paraná', 'Uruguay', 'Paraguay'] as const;
export type RioPerfil = (typeof RIOS_PERFIL)[number];

/** De río arriba a río abajo. Van de norte a sur, menos el Paraná entre Posadas y Corrientes, que va de este a oeste. */
export const orden = (rio: string, e: EstacionRio): number => (rio === 'Paraná' && e.lat! <= -27.1 && e.lat! >= -27.7 ? 27.1 + Math.max(0, Math.min(0.6, (-55 - e.lon!) * 0.15)) : -e.lat!);

export const puertos = (es: EstacionRio[], rio: string, now: number): EstacionRio[] =>
  es.filter((e) => e.rio === rio && e.lat !== null && e.h !== null && e.alerta !== null && esActual(e, now)).sort((a, b) => orden(rio, a) - orden(rio, b));

const cm = (v: number) => (Math.abs(v) >= 1 ? `${Math.abs(v).toFixed(2).replace('.', ',')} m` : `${Math.round(Math.abs(v) * 100)} cm`);

export function perfilHtml(es: EstacionRio[], rio: RioPerfil | null, now: number): string {
  const botones = `<div class="ev-c" role="group" aria-label="Río">${RIOS_PERFIL.map((r) => `<button type="button" data-rpf="${r}" aria-pressed="${r === rio}">Río ${r}</button>`).join('')}</div>`;
  const cab = `<section class="rpf"><h3 class="rio-h">Cómo viene la crecida, puerto por puerto</h3>${botones}`;
  if (!rio) return `${cab}</section>`;
  const xs = puertos(es, rio, now);
  if (xs.length < 3) return `${cab}<p class="muted small">Ahora no hay datos suficientes de este río.</p></section>`;
  const v = xs.map((e) => e.h! - e.alerta!), abs = v.map(Math.abs).sort((a, b) => a - b),
    // Uno muy pasado (Iguazú) aplastaría al resto: la barra se corta y el número dice cuánto es.
    tope = Math.max(1, abs[Math.floor(0.85 * (v.length - 1))]), arriba = v.filter((x) => x >= 0).length;
  const suben = xs.filter((e) => (e.d24 ?? 0) >= 0.05), bajan = xs.filter((e) => (e.d24 ?? 0) <= -0.05);
  const pct = (x: number) => (Math.min(1, Math.abs(x) / tope) * 50).toFixed(1);
  const donde = (ys: EstacionRio[]) => (ys.length === 1 ? ys[0].nombre : `${ys[0].nombre} a ${ys.at(-1)!.nombre}`);
  // Un tramo solo se nombra si la mayoría de los puertos de esa parte hace lo mismo.
  const tramo = (ys: EstacionRio[]) => ys.length > 1 && ys.length >= 0.6 * (xs.indexOf(ys.at(-1)!) - xs.indexOf(ys[0]) + 1);
  const mov = [suben.length ? `sube en ${suben.length}${tramo(suben) ? ` (de ${donde(suben)})` : ''}` : '', bajan.length ? `baja en ${bajan.length}${tramo(bajan) ? ` (de ${donde(bajan)})` : ''}` : ''].filter(Boolean).join(' y ');
  return `${cab}<p class="ev-s"><b>${arriba} de ${xs.length}</b> puertos están en su nivel de alerta o más arriba. ${mov ? `En 24 h ${mov}.` : 'En 24 h casi no cambió.'}</p>
    <div class="rpf-k"><span>Le falta</span><span>Se pasó</span></div>
    <ol class="rpf-l">${xs
      .map((e, i) => {
        const d = v[i], evac = e.evac !== null && e.evac - e.alerta! <= tope ? 50 + Number(pct(e.evac - e.alerta!)) : null;
        const c = e.evac !== null && e.h! >= e.evac ? '#dc2626' : d >= 0 ? '#f97316' : '#2f8fd8';
        const t = e.d24 ?? 0;
        return `<li><button type="button" data-rio="${esc(e.id)}"><span>${esc(e.nombre)}</span><i class="rpf-b"><b style="${d >= 0 ? 'left' : 'right'}:50%;width:${pct(d)}%;background:${c}"></b>${evac !== null ? `<u style="left:${evac.toFixed(1)}%"></u>` : ''}</i><em>${d >= 0 ? '+' : '−'}${cm(d)}<small>${Math.abs(t) < 0.01 ? '=' : t > 0 ? '▲' : '▼'}</small></em></button></li>`;
      })
      .join('')}</ol>
    <p class="muted small">De río arriba (primero) a río abajo. La línea del medio es el nivel de alerta de cada puerto; la rayita roja, el de evacuación. La flecha: qué hizo en 24 h. El agua tarda días en bajar de un puerto a otro.</p></section>`;
}
