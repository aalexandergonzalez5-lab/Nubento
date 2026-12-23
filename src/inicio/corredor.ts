/** La vista «Corredor de tornados» del mapa de riesgo: el corredor de Sudamérica, los tornados registrados y cuándo pasaron. Se baja solo al abrirlo. */
import { esc } from '../ui/panel.ts';
import { CORREDOR, CORREDOR_NUCLEO, TORNADOS, type Tornado } from './tornados-datos.ts';

const poli = (r: [number, number][], n: number): GeoJSON.Feature => ({ type: 'Feature', properties: { n }, geometry: { type: 'Polygon', coordinates: [r] } });
export const ZONA: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [poli(CORREDOR, 0), poli(CORREDOR_NUCLEO, 1)] };
export const REALES: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: TORNADOS.map(([, , lon, lat, , , f], k) => ({ type: 'Feature', properties: { k, f }, geometry: { type: 'Point', coordinates: [lon, lat] } })) };

const FUERZA = ['débil', 'débil', 'fuerte', 'fuerte', 'violento', 'violento'];
/** «10 de enero de 2001, cerca de las 0 h». */
const cuando = ([f, h]: Tornado) => `${new Date(`${f}T12:00:00Z`).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}, cerca de las ${h} h`;
export const fichaReal = (ks: number[]) => `<div class="mr-f"><button type="button" class="mr-x" data-rx aria-label="Cerrar">×</button><b>${ks.length > 1 ? 'Tornados que ya pasaron' : 'Tornado que ya pasó'}</b><ul>${ks
  .map((k) => TORNADOS[k]).map((t) => `<li class="mr-real"><i></i><span><b>${esc(t[4])}, ${t[5]}</b>${cuando(t)}</span><em>${t[6] < 0 ? '' : `F${t[6]}, ${FUERZA[t[6]]}`}</em></li>`).join('')}</ul></div>`;

/** Barras de cuántos hubo en cada mes o rato del día. */
function barras(titulo: string, xs: [string, string, number][]): string {
  const m = Math.max(...xs.map((x) => x[2]));
  return `<figure class="mr-bar"><figcaption>${titulo}</figcaption><div>${xs.map(([n, largo, v]) => `<span title="${largo}: ${v}"><em>${v || ''}</em><i style="height:${Math.round((v / m) * 52) + (v ? 2 : 0)}px"></i>${n}</span>`).join('')}</div></figure>`;
}
const MESES = ['julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio'];
export function cuandoHtml(): string {
  const mes = MESES.map((n, i): [string, string, number] => [n[0].toUpperCase(), n, TORNADOS.filter((t) => Number(t[0].slice(5, 7)) === ((i + 6) % 12) + 1).length]);
  const rato = Array.from({ length: 8 }, (_, i): [string, string, number] => [`${i * 3} h`, `de ${i * 3} a ${i * 3 + 3} h`, TORNADOS.filter((t) => Math.floor(t[1] / 3) === i).length]);
  return `<h3>El corredor de tornados</h3><p class="ini-sub">La línea marca la zona de Sudamérica donde más se dan. Los puntos son ${TORNADOS.length} tornados registrados entre 1992 y 2020: tocá uno para ver cuál fue. Afuera de la línea también puede haber. Nubento no pronostica tornados: los avisos son los del SMN.</p>
  <div class="mr-bars">${barras('En qué mes', mes)}${barras('A qué hora', rato)}</div>
  <p class="ini-fte">Tornados: <a href="https://doi.org/10.5281/zenodo.10476311" target="_blank" rel="noopener">Veloso-Aguila, 2024</a> (CC BY 4.0). Son los que alguien vio y denunció: en el campo y en Brasil faltan muchos. Corredor: cuenta de Nubento con esos tornados y 30 años de clima (<a href="https://cds.climate.copernicus.eu" target="_blank" rel="noopener">ERA5, Copernicus</a>).</p>`;
}
