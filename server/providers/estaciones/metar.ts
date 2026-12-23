/**
 * Aeropuertos (METAR) por el Aviation Weather Center de la NOAA. Se usan sus archivos de caché, como pide para listas
 * grandes: https://aviationweather.gov/data/api/
 */
import { gunzipSync } from 'node:zlib';
import { enZona, humedadDe, type EstacionMeteo, type PaisEstacion } from '../../../shared/estaciones.ts';
import { KT, grados, hpa, temp, val } from './comun.ts';

export const METAR_URL = 'https://aviationweather.gov/data/cache/metars.cache.csv.gz';
export const METAR_LISTA = 'https://aviationweather.gov/data/cache/stations.cache.json.gz';

const PAIS: Record<string, PaisEstacion> = { SA: 'AR', SU: 'UY', SG: 'PY', SC: 'CL', SB: 'BR' };
const paisDe = (id: string) => PAIS[id.slice(0, 2)];
const abrir = (z: Uint8Array) => gunzipSync(z, { maxOutputLength: 60_000_000 }).toString('utf8');

/** Campos de una línea CSV (con comillas). */
export function csv(l: string): string[] {
  const out: string[] = [];
  let c = '';
  let q = false;
  for (let i = 0; i < l.length; i++) {
    const x = l[i];
    if (q) {
      if (x === '"' && l[i + 1] === '"') c += l[++i];
      else if (x === '"') q = false;
      else c += x;
    } else if (x === '"') q = true;
    else if (x === ',') {
      out.push(c);
      c = '';
    } else c += x;
  }
  out.push(c);
  return out;
}

/** "Buenos Aires/Pistarini Arpt" → "Buenos Aires (Pistarini)". */
export function nombreAeropuerto(s: string): string {
  const [a, ...r] = s.replace(/\b(Arpt|Intl|Airport|Fld|Muni|Rgnl)\b\.?/g, '').split('/').map((x) => x.replace(/\s+/g, ' ').trim());
  const b = r.filter(Boolean).join(' ');
  return b ? `${a} (${b})` : a;
}

export function leerNombres(z: Uint8Array): Map<string, string> {
  const out = new Map<string, string>();
  for (const x of JSON.parse(abrir(z)) as { icaoId?: string; site?: string }[]) if (x.icaoId && x.site && paisDe(x.icaoId)) out.set(x.icaoId, nombreAeropuerto(x.site));
  return out;
}

/** Lo que importa del tiempo presente (código de la OMM): tormenta, granizo, tipo de precipitación, niebla. */
export function fenomenos(wx: string): string | null {
  const out: string[] = [];
  for (const g of wx.split(/\s+/)) {
    const m = /^([+-]?)(VC)?(MI|PR|BC|DR|BL|SH|TS|FZ)?((?:DZ|RA|SN|SG|PL|GR|GS|BR|FG|FU|DU|SA|HZ|SQ|FC|VA)*)$/.exec(g);
    if (!m || !g) continue;
    const xs: string[] = m[4].match(/../g) ?? [];
    const [int, cerca, des] = [m[1], m[2], m[3]];
    const agua = xs.includes('RA') ? 'lluvia' : xs.includes('DZ') ? 'llovizna' : xs.includes('SN') ? 'nieve' : '';
    const fza = int === '+' ? (agua === 'nieve' || agua === 'lluvia' || agua === 'llovizna' ? ' fuerte' : '') : int === '-' ? ' débil' : '';
    if (des === 'TS') out.push(cerca ? 'tormenta en las cercanías' : agua ? `tormenta con ${agua}${fza}` : 'tormenta sin lluvia en la estación');
    else if (agua) out.push(`${des === 'SH' ? 'chaparrones de ' : ''}${agua}${fza}${des === 'FZ' ? ' que se congela' : ''}`);
    else if (des === 'SH') out.push(cerca ? 'chaparrones en las cercanías' : 'chaparrones');
    if (xs.includes('GR')) out.push('granizo');
    if (xs.includes('GS')) out.push('granizo chico');
    if (xs.includes('SQ')) out.push('línea de turbonada');
    if (xs.includes('FC')) out.push('nube embudo o tornado');
    if (xs.includes('FG')) out.push(cerca || des ? 'bancos de niebla' : 'niebla');
    if (xs.includes('BR')) out.push('neblina');
    if (xs.includes('HZ')) out.push('bruma');
    if (xs.includes('FU')) out.push('humo');
    if (xs.includes('DU') || xs.includes('SA')) out.push('polvo o arena en el aire');
  }
  const s = [...new Set(out)].join(', ');
  return s ? s[0].toUpperCase() + s.slice(1) : null;
}

/** Octavos cubiertos: cuenta la capa que más tapa. Sin capas informadas, undefined. */
export function octavosDe(capas: string[]): number | undefined {
  const O: Record<string, number> = { SKC: 0, CLR: 0, CAVOK: 0, NSC: 0, NCD: 0, FEW: 2, SCT: 4, BKN: 6, OVC: 8, OVX: 9, VV: 9 };
  const xs = capas.map((x) => O[x]).filter((x) => x !== undefined);
  return xs.length ? Math.max(...xs) : undefined;
}

export function leerMetar(z: Uint8Array, nombres: Map<string, string>): EstacionMeteo[] {
  const ls = abrir(z).split(/\r?\n/);
  const h = ls.findIndex((l) => l.startsWith('raw_text,'));
  if (h < 0) throw new Error('Cambió el formato de los METAR');
  const cab = ls[h].split(',');
  const col = (k: string) => cab.indexOf(k);
  const C = Object.fromEntries(['station_id', 'observation_time', 'latitude', 'longitude', 'temp_c', 'dewpoint_c', 'wind_dir_degrees', 'wind_speed_kt', 'wind_gust_kt', 'altim_in_hg', 'wx_string', 'elevation_m'].map((k) => [k, col(k)]));
  if (C.station_id < 0 || C.temp_c < 0 || C.observation_time < 0) throw new Error('Cambió el formato de los METAR');
  const capas = cab.flatMap((k, i) => (k === 'sky_cover' ? [i] : []));
  const out = new Map<string, EstacionMeteo>();
  for (const l of ls.slice(h + 1)) {
    if (!/^"?(METAR|SPECI)?\s*(COR\s+)?S[AUGCB]/.test(l)) continue;
    const c = csv(l);
    const id = c[C.station_id];
    const pais = paisDe(id ?? '');
    const lat = val(c[C.latitude], -90, 90);
    const lon = val(c[C.longitude], -180, 180);
    const t = new Date(c[C.observation_time]);
    if (!pais || lat === null || lon === null || !enZona(lon, lat) || Number.isNaN(t.getTime())) continue;
    const prev = out.get(id);
    if (prev && Date.parse(prev.t) >= t.getTime()) continue;
    const te = temp(c[C.temp_c]);
    const td = temp(c[C.dewpoint_c]);
    const kt = val(c[C.wind_speed_kt], 0, 150);
    const raf = val(c[C.wind_gust_kt], 1, 200);
    const inHg = val(c[C.altim_in_hg], 20, 33);
    const nubes = octavosDe(capas.map((i) => c[i]));
    out.set(id, {
      id: `metar-${id}`,
      red: 'METAR',
      pais,
      nombre: nombres.get(id) ?? id,
      lon,
      lat,
      alt: val(c[C.elevation_m], -400, 6000),
      t: t.toISOString(),
      temp: te,
      rocio: td,
      st: null,
      hum: te !== null && td !== null ? humedadDe(te, td) : null,
      humCalc: true,
      viento: kt === null ? null : Math.round(kt * KT),
      // "VRB" (variable) no es un número; 0 con viento 0 es calma.
      dir: kt ? grados(c[C.wind_dir_degrees]) : null,
      rafaga: raf === null ? null : Math.round(raf * KT),
      presion: inHg === null ? null : hpa(Math.round(inHg * 33.8639)),
      presionEn: 'mar',
      lluvia: null,
      cielo: fenomenos(c[C.wx_string] ?? ''),
      ...(nubes === undefined ? {} : { nubes }),
    });
  }
  if (!out.size) throw new Error('Los METAR vinieron sin aeropuertos de la zona');
  return [...out.values()];
}
