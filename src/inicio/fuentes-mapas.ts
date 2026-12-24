/** Al costado del mapa de riesgo: cada mapa con sus colores, los datos que usa y los estudios de donde salen las cuentas. */
import { GRADO_TEXT, GRADOS } from '../../shared/modelos.ts';
import { iconoSvg, type Icono } from '../warnings/iconos.ts';
import type { Que } from './riesgo-cuentas.ts';

/** Nombre, de quién es, enlace. */
type Fuente = [nombre: string, que: string, url: string];
const F = {
  ecmwf: ['ECMWF', 'Modelo europeo. Datos abiertos, CC BY 4.0', 'https://www.ecmwf.int/en/forecasts/datasets/open-data'],
  gfs: ['GFS', 'Modelo de Estados Unidos (NOAA)', 'https://registry.opendata.aws/noaa-gfs-bdp-pds/'],
  icon: ['ICON', 'Modelo alemán (DWD), CC BY 4.0', 'https://opendata.dwd.de/'],
  goes: ['GOES-19: nubes y rayos', 'Satélite de la NOAA. Solo en el mapa de hoy', 'https://registry.opendata.aws/noaa-goes/'],
  lluvia: ['Lluvia por satélite', 'Cálculo de Nubento con las nubes y los rayos del GOES-19. Solo hoy', 'https://github.com/aalexandergonzalez5-lab/Nubento/blob/main/docs/lluvia-satelite.md'],
  estaciones: ['Estaciones', 'SMN, aeropuertos (METAR) e INA. Solo hoy', 'https://www.smn.gob.ar/'],
  acp: ['Avisos a corto plazo', 'SMN, CC BY 4.0. De referencia: no cambian el cálculo', 'https://www.smn.gob.ar/alertas'],
  globos: ['Globos sonda', 'Los servicios de cada país, por la NOAA', 'https://www.ncei.noaa.gov/products/weather-balloon/integrated-global-radiosonde-archive'],
  ship: ['Índice SHIP', 'SPC, Estados Unidos', 'https://www.spc.noaa.gov/exper/mesoanalysis/help/help_sigh.html'],
  scp: ['Índice de superceldas (SCP)', 'SPC, Estados Unidos: de ahí salen los ingredientes', 'https://www.spc.noaa.gov/exper/mesoanalysis/help/help_scp.html'],
  giro: ['Hacia dónde va una supercelda', 'Bunkers y otros, 2000', 'https://www.weather.gov/media/unr/soo/scm/BKZTW00.pdf'],
  windex: ['Índice WINDEX', 'McCann, 1994', 'https://www.spc.noaa.gov/publications/mccann/windex.pdf'],
  holleman: ['Estimar ráfagas de tormenta', 'Holleman, KNMI, 2001', 'https://cdn.knmi.nl/system/data_center_publications/files/000/066/635/original/ir_windgust_copy1.pdf'],
  rafagas: ['Ráfagas medidas en 527 tormentas', 'Ajuste de Nubento con aeropuertos argentinos (NOAA)', 'https://github.com/aalexandergonzalez5-lab/Nubento/blob/main/docs/rafagas.md'],
  radar: ['6346 tormentas comparadas con el radar', 'Ajuste de Nubento con el radar de Estados Unidos (MRMS, NOAA)', 'https://github.com/aalexandergonzalez5-lab/Nubento/blob/main/docs/calibracion-tormentas.md'],
  granizoAr: ['Granizo en estaciones argentinas', 'Comparación de Nubento con informes de 2018 a 2022 (NOAA)', 'https://github.com/aalexandergonzalez5-lab/Nubento/blob/main/docs/calibracion-tormentas.md#el-tope-y-el-granizo-con-casos-de-ac%C3%A1-23122026'],
  topes: ['El tope y el granizo grande', 'Bang y otros, NASA, 2025', 'https://ntrs.nasa.gov/citations/20250010299'],
  severa: ['Desde cuándo es severo', 'SPC, Estados Unidos', 'https://www.spc.noaa.gov/faq/'],
  brasil: ['Granizo y ráfagas en el sur de Brasil', 'dos Santos, Allen y Nascimento, 2025', 'https://par.nsf.gov/servlets/purl/10715339'],
  cordoba: ['Granizo en Córdoba', 'Elkins y Hence, 2024', 'https://par.nsf.gov/servlets/purl/10539954'],
  relampago: ['Campaña RELAMPAGO en Córdoba', 'Schumacher y otros, 2021', 'https://par.nsf.gov/servlets/purl/10275464'],
  tornados: ['74 tornados de Sudamérica', 'Veloso-Aguila y otros, 2024', 'https://par.nsf.gov/servlets/purl/10495056'],
  tornadosBr: ['Tornados del sur de Brasil', 'dos Santos y otros, 2023', 'https://par.nsf.gov/servlets/purl/10510960'],
  lista: ['Lista de tornados registrados', 'Veloso-Aguila, 2024, CC BY 4.0', 'https://doi.org/10.5281/zenodo.10476311'],
  era5: ['ERA5', '30 años de clima (Copernicus)', 'https://cds.climate.copernicus.eu'],
  osm: ['OpenStreetMap', 'Fondo y límites del mapa, con OpenFreeMap y OpenMapTiles. Municipios de Brasil: IBGE', 'https://www.openstreetmap.org/copyright'],
  limites: ['Zonas', 'Países de Natural Earth y provincias del IGN', 'https://www.naturalearthdata.com/'],
} satisfies Record<string, Fuente>;
type Id = keyof typeof F;

const AHORA: Id[] = ['goes', 'lluvia', 'estaciones', 'acp', 'globos'];
const MAPAS: { q: Que; ico: Icono | null; nombre: string; corto: string; datos: Id[]; estudios: Id[] }[] = [
  { q: 'todo', ico: null, nombre: 'Todo', corto: 'El riesgo más alto entre granizo, ráfagas, superceldas y lluvia', datos: ['ecmwf', 'gfs', 'icon', ...AHORA], estudios: ['severa', 'brasil', 'cordoba', 'relampago'] },
  { q: 'granizo', ico: 'granizo', nombre: 'Granizo', corto: 'ECMWF, GFS y tormentas de ahora', datos: ['ecmwf', 'gfs', ...AHORA], estudios: ['ship', 'radar', 'granizoAr', 'topes', 'cordoba'] },
  { q: 'rafagas', ico: 'viento', nombre: 'Ráfagas', corto: 'ECMWF, GFS, ICON y tormentas de ahora', datos: ['ecmwf', 'gfs', 'icon', ...AHORA], estudios: ['windex', 'holleman', 'rafagas', 'severa'] },
  { q: 'supercelda', ico: 'tormenta', nombre: 'Supercelda', corto: 'ECMWF, GFS, ICON y tormentas de ahora', datos: ['ecmwf', 'gfs', 'icon', ...AHORA], estudios: ['scp', 'giro', 'radar', 'lista', 'tornados', 'tornadosBr', 'era5'] },
  { q: 'lluvia', ico: 'lluvia', nombre: 'Lluvia fuerte', corto: 'ECMWF, GFS, ICON y lluvia por satélite', datos: ['ecmwf', 'gfs', 'icon', ...AHORA], estudios: ['radar'] },
];
const lista = (titulo: string, ids: Id[]) => (ids.length ? `<h4>${titulo}</h4><ul>${ids.map((k) => { const [n, d, u] = F[k]; return `<li><a href="${u}" target="_blank" rel="noopener">${n}</a><span>${d}</span></li>`; }).join('')}</ul>` : '');

export const fuentesHtml = (): string => `<h2>Fuentes de los mapas</h2><p class="ini-sub">Tocá un mapa para ver sus colores y de dónde sale.</p><div class="sv-como mr-fu">${MAPAS.map((m) => `<details data-fq="${m.q}"><summary>${m.ico ? iconoSvg(m.ico) : ''}<span>${m.nombre}<small>${m.corto}</small></span></summary>
<p class="sv-ley">${GRADOS.map((c) => `<span class="g${c}"><i></i>${GRADO_TEXT[c]}</span>`).join('')}<span><i class="co"></i>Tormentas comunes</span></p>${lista('Datos', m.datos)}${lista('Estudios e índices', m.estudios)}</details>`).join('')}
<details><summary><span>Fondo del mapa<small>OpenStreetMap, Natural Earth e IGN</small></span></summary>${lista('Datos', ['osm', 'limites'])}</details></div>
<p class="ini-fte">Las cuentas y los colores son de Nubento: ninguna de estas fuentes hizo ni revisó estos mapas.</p>`;
