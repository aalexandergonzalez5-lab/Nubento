/**
 * DMH de Paraguay: página pública "Nivel del Río" (estaciones convencionales, una lectura por día).
 * No hay archivo de datos: se lee la tabla. Los niveles de alerta los aporta el INA, que los tiene para las estaciones
 * principales; el resto queda sin nivel de referencia.
 */
import { estadoDe, type EstacionRio } from '../../../shared/rios.ts';

export const DMH_URL = 'https://www.meteorologia.gov.py/nivel-rio/indexconvencional.php';

/**
 * Coordenadas y niveles (alerta, evacuación en m) que tiene cargados el INA para estas estaciones
 * (alerta.ina.gob.ar/a5/obs/puntual/estaciones, leído el 21/12/2026). null: el INA no tiene nivel.
 */
const INA_REF: Record<string, { lon: number; lat: number; alerta: number | null; evac: number | null }> = {
  '2000086033': { lon: -58.163, lat: -20.227, alerta: 5, evac: 5.5 }, // Bahía Negra
  '2000086010': { lon: -57.868, lat: -21.042, alerta: 6, evac: 7 }, // Fuerte Olimpo
  '2000086088': { lon: -57.958, lat: -22.158, alerta: null, evac: null }, // Vallemí
  '2000086134': { lon: -57.444, lat: -23.458, alerta: 6, evac: 7 }, // Concepción
  '2000086183': { lon: -57.151, lat: -24.448, alerta: 5.5, evac: 6.5 }, // Rosario
  '2000086218': { lon: -57.649, lat: -25.272, alerta: 4.5, evac: 5.5 }, // Asunción
  '2000086211': { lon: -57.571, lat: -25.513, alerta: 5.5, evac: 7.5 }, // Villeta
  '2000086254': { lon: -58.147, lat: -26.189, alerta: 6, evac: 7 }, // Alberdi
  '2000086255': { lon: -58.311, lat: -26.858, alerta: 7, evac: 8 }, // Pilar
  '2000086261': { lon: -56.831, lat: -27.389, alerta: null, evac: null }, // Ayolas
  '2000086210': { lon: -54.302, lat: -24.078, alerta: null, evac: null }, // Salto del Guairá
  '2000086248': { lon: -54.603, lat: -25.516, alerta: null, evac: null }, // Ciudad del Este
};
/** Las que el INA no tiene: ubicación del pueblo en OpenStreetMap (la escala está en su costa). */
const LUGAR: Record<string, [number, number]> = {
  'isla margarita': [-57.888, -21.689],
  'puerto antequera': [-57.2, -24.086],
  humaitá: [-58.508, -27.069],
  cerrito: [-57.64, -27.339],
  'paso de patria': [-58.542, -27.243],
  'panchito lópez': [-57.287, -27.388],
  coratei: [-56.965, -27.419],
  'ita corá': [-58.213, -27.234],
  'san cosme y san damían': [-56.331, -27.316],
  encarnación: [-55.867, -27.338],
  'pozo hondo': [-62.516, -22.371],
};

const DAY = 86400_000;
const num = (s: string) => {
  const m = /-?\d+(?:[.,]\d+)?/.exec(s);
  return m ? Number(m[0].replace(',', '.')) : null;
};
/** "21-12-2026" → ISO de la medianoche paraguaya (UTC−3 fijo desde octubre de 2024). */
const fecha = (s: string) => {
  const m = /(\d{2})-(\d{2})-(\d{4})/.exec(s);
  return m ? `${m[3]}-${m[2]}-${m[1]}T03:00:00.000Z` : null;
};
const ent: Record<string, string> = { aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', amp: '&', nbsp: ' ', gt: '>', lt: '<' };
const texto = (h: string) => h.replace(/<[^>]*>/g, ' ').replace(/&(\w+);/g, (m, k: string) => ent[k] ?? m).replace(/\s+/g, ' ').trim();
const RIO: Record<string, string> = { PARAGUAY: 'Paraguay', PARANA: 'Paraná', 'PARANÁ': 'Paraná', PILCOMAYO: 'Pilcomayo', TEBICUARY: 'Tebicuary', NEGRO: 'Negro' };

export function leerDmh(html: string, now: number): EstacionRio[] {
  const out: EstacionRio[] = [];
  let filas = 0;
  for (const sec of html.split(/<h3[^>]*>/i).slice(1)) {
    const titulo = /^\s*R[IÍ]O\s+([^<]+)</i.exec(sec)?.[1].trim().toUpperCase();
    if (!titulo) continue;
    for (const tr of sec.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const td = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
      if (td.length < 6) continue;
      filas++;
      const code = /code=(\d+)/.exec(tr[1])?.[1];
      const nombre = texto(td[0]);
      const t = fecha(texto(td[1]));
      const h = num(texto(td[2]));
      // Las brasileñas ya vienen del SGB, con su estado oficial.
      if (!code || !t || h === null || now - Date.parse(t) > 3 * DAY || / - Brasil$/i.test(nombre)) continue;
      const r = INA_REF[code];
      const lugar = LUGAR[nombre.toLowerCase()];
      const cm = num(texto(td[3]));
      const mx = /(-?[\d.]+)\s*m\s*-+>\s*(\S+)/.exec(texto(td[5]));
      out.push({
        id: `dmh-${code}`,
        fuente: 'DMH',
        pais: 'PY',
        nombre,
        rio: RIO[titulo] ?? titulo.charAt(0) + titulo.slice(1).toLowerCase(),
        lon: r?.lon ?? lugar?.[0] ?? null,
        lat: r?.lat ?? lugar?.[1] ?? null,
        h,
        t,
        dia: true,
        d24: cm === null ? null : cm / 100,
        alerta: r?.alerta ?? null,
        evac: r?.evac ?? null,
        estado: estadoDe(h, r?.alerta ?? null, r?.evac ?? null),
        max: mx && fecha(mx[2]) ? { h: Number(mx[1]), fecha: fecha(mx[2])! } : undefined,
      });
    }
  }
  if (!filas) throw new Error('La página de niveles de la DMH cambió de formato');
  return out;
}
