/** Estaciones automáticas de Paraguay (DMH) y Uruguay (INUMET). */
import type { EstacionMeteo } from '../../../shared/estaciones.ts';
import { enZona } from '../../../shared/estaciones.ts';
import { KT, conDatos, grados, hpa, hum, r1, temp, val } from './comun.ts';

/** Archivo que la DMH ofrece para consumir ("Acceso a Datos" en https://www.meteorologia.gov.py/emas/). */
export const DMH_EMAS = 'https://www.meteorologia.gov.py/emas/data.json';
/** Página pública de INUMET: los datos vienen adentro (no hay archivo aparte). */
export const INUMET_EMAS = 'https://www.inumet.gub.uy/index.php/tiempo/estaciones-meteorologicas-automaticas';

interface V {
  valor?: number | string | null;
}
interface Ema {
  metadatos?: { codigo?: string; nombre?: string; altura?: number; latitud?: number; longitud?: number; red?: string };
  ultima_observacion?: Record<string, V> & { fecha?: { utc?: string } };
}

export function leerEmasPy(txt: string): EstacionMeteo[] {
  const d = JSON.parse(txt) as { estaciones?: Record<string, Ema> };
  if (!d.estaciones) throw new Error('Cambió el formato de las estaciones de la DMH');
  const out: EstacionMeteo[] = [];
  for (const { metadatos: m, ultima_observacion: o } of Object.values(d.estaciones)) {
    const t = new Date(o?.fecha?.utc?.replace(/([+-]\d{2})(\d{2})$/, '$1:$2') ?? NaN);
    const lon = val(m?.longitud, -180, 180);
    const lat = val(m?.latitud, -90, 90);
    if (!m?.codigo || !o || lon === null || lat === null || !enZona(lon, lat) || Number.isNaN(t.getTime())) continue;
    const ms = val(o.velocidad_viento?.valor, 0, 90);
    const qnh = hpa(o.presion_qnh?.valor);
    const mm = val(o.precipitacion?.valor, 0, 500);
    const e: EstacionMeteo = {
      id: `dmh-${m.codigo}`,
      red: 'DMH',
      pais: 'PY',
      nombre: m.nombre ?? m.codigo,
      lon,
      lat,
      alt: val(m.altura, -100, 6000),
      t: t.toISOString(),
      temp: temp(o.temperatura_aire?.valor),
      rocio: null,
      st: null,
      hum: hum(o.humedad_relativa?.valor),
      viento: ms === null ? null : Math.round(ms * 3.6),
      dir: ms ? grados(o.direccion_viento?.valor) : null,
      rafaga: null,
      presion: qnh ?? hpa(o.presion_qfe?.valor),
      presionEn: qnh === null ? 'est' : 'mar',
      // La DMH no dice de cuánto tiempo es.
      lluvia: mm === null ? null : { mm, que: 'dato' },
      cielo: null,
    };
    if (m.red && !/^Dirección de Meteorología/.test(m.red)) e.de = m.red;
    if (conDatos(e)) out.push(e);
  }
  return out;
}

/** Objeto JSON que sigue a `marca` dentro de la página, contando llaves fuera de los textos. */
export function jsonTras(html: string, marca: string): unknown {
  const i = html.indexOf(marca);
  const a = i < 0 ? -1 : html.indexOf('{', i + marca.length);
  if (a < 0) throw new Error('Cambió el formato de las estaciones de INUMET');
  let n = 0;
  let s = false;
  for (let k = a; k < html.length; k++) {
    const c = html[k];
    if (s) {
      if (c === '\\') k++;
      else if (c === '"') s = false;
    } else if (c === '"') s = true;
    else if (c === '{') n++;
    else if (c === '}' && --n === 0) return JSON.parse(html.slice(a, k + 1));
  }
  throw new Error('La página de INUMET vino cortada');
}

interface Estado {
  estaciones: { id: number; NombreEstacion: string }[];
  variables: { variable: string }[];
  fechas: string[];
  observaciones: { datos: (string | number | null)[][] }[];
}
interface Lugares {
  estaciones: { id: number; Latitud: number; Longitud: number; Altitud: number | null; administracion?: string }[];
}

export function leerInumet(html: string): EstacionMeteo[] {
  const d = jsonTras(html, 'var estadoActual =') as Estado;
  const lug = new Map((jsonTras(html, 'var estaciones =') as Lugares).estaciones.map((x) => [x.id, x]));
  const t = new Date(d.fechas?.at(-1) ?? NaN);
  if (!d.estaciones?.length || !d.variables || Number.isNaN(t.getTime())) throw new Error('Cambió el formato de las estaciones de INUMET');
  const iv = new Map(d.variables.map((v, i) => [v.variable, i]));
  const out: EstacionMeteo[] = [];
  d.estaciones.forEach((s, i) => {
    const l = lug.get(s.id);
    const v = (k: string) => d.observaciones[iv.get(k) ?? -1]?.datos[i]?.at(-1) ?? null;
    const lon = val(l?.Longitud, -180, 180);
    const lat = val(l?.Latitud, -90, 90);
    if (lon === null || lat === null || !enZona(lon, lat)) return;
    const kt = val(v('IntViento'), 0, 150);
    const raf = val(v('IntRafaga'), 1, 200);
    const mar = hpa(v('PresAtmMar'));
    const mm = val(v('precipHoraria'), 0, 300);
    // Las del INMET de Brasil las publica con el prefijo "EMA-".
    const inmet = /^EMA-/.test(s.NombreEstacion);
    const nombre = s.NombreEstacion.replace(/^EMA-/, '').replace(/\s+G\d+$/, '').replace(/\s*\(Automática\)$/, '').trim();
    const e: EstacionMeteo = {
      id: `inumet-${s.id}`,
      red: 'INUMET',
      pais: inmet ? 'BR' : 'UY',
      nombre: inmet ? nombre.toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase()).replace(/\bDo\b/g, 'do') : nombre,
      lon,
      lat,
      alt: val(l!.Altitud, -100, 6000),
      t: t.toISOString(),
      temp: temp(v('TempAire')),
      rocio: temp(v('TempPtoRocio')),
      st: null,
      hum: hum(v('HumRelativa')),
      viento: kt === null ? null : Math.round(kt * KT),
      dir: kt ? grados(v('DirViento')) : null,
      rafaga: raf === null ? null : Math.round(raf * KT),
      presion: mar ?? hpa(v('PresAtmEst')),
      presionEn: mar === null ? 'est' : 'mar',
      lluvia: mm === null ? null : { mm: r1(mm), que: 'hora' },
      cielo: null,
    };
    if (inmet) e.de = 'INMET (Brasil)';
    else if (/^INIA\b/.test(nombre)) e.de = 'INIA';
    if (conDatos(e)) out.push(e);
  });
  return out;
}
