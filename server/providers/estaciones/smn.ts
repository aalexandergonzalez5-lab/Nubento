/**
 * SMN: datos abiertos "Estado del tiempo presente" y "Listado de estaciones". Las dos direcciones son las que figuran en
 * datos.gob.ar (conjuntos smn-estado-tiempo-presente y smn-listado-estaciones-meteorologicas-smn).
 */
import { inflateRawSync } from 'node:zlib';
import type { EstacionMeteo, PuntoHist } from '../../../shared/estaciones.ts';
import { grados, hpa, hum, temp, val } from './comun.ts';

export const SMN_TIEMPO = 'https://ssl.smn.gob.ar/dpd/zipopendata.php?dato=tiepre';
export const SMN_LISTA = 'https://ssl.smn.gob.ar/dpd/zipopendata.php?dato=estaciones';

/** Primer archivo de un zip (los del SMN traen uno solo), en Latin-1. */
export function textoDelZip(z: Uint8Array): string {
  const b = Buffer.from(z.buffer, z.byteOffset, z.byteLength);
  // Del directorio central salen el tamaño y el lugar: la cabecera local puede traerlos en cero.
  const c = b.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  if (b.readUInt32LE(0) !== 0x04034b50 || c < 0) throw new Error('El SMN no devolvió un zip');
  const metodo = b.readUInt16LE(c + 10);
  const largo = b.readUInt32LE(c + 20);
  const loc = b.readUInt32LE(c + 42);
  const ini = loc + 30 + b.readUInt16LE(loc + 26) + b.readUInt16LE(loc + 28);
  const d = b.subarray(ini, ini + largo);
  return (metodo === 8 ? inflateRawSync(d, { maxOutputLength: 20_000_000 }) : d).toString('latin1');
}

/** Lecturas por hora del día anterior y extremas de los últimos 365 días (también publicados en datos.gob.ar). */
export const SMN_HORARIO = 'https://ssl.smn.gob.ar/dpd/zipopendata.php?dato=datohorario';
export const SMN_365 = 'https://ssl.smn.gob.ar/dpd/zipopendata.php?dato=regtemp';

export interface FichaSmn {
  oaci: string;
  nombre: string;
  lon: number;
  lat: number;
  alt: number | null;
}

const clave = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(aero|b a)\b/g, ' ')
    .replace(/\b(obs|observatorio)\b/g, 'observatorio')
    .replace(/\s+/g, ' ')
    .trim();

/** Nombres que en un archivo y en el otro se escriben distinto → indicador de la OACI (o número de la OMM). */
const ALIAS: Record<string, string> = {
  'aeroparque buenos aires': 'SABE',
  'buenos aires': 'SABA',
  'pcia roque saenz pena': 'SARS',
  'esc aviacion militar': 'SACE',
  'villa maria del rio seco': 'SACV',
  'base carlini': 'SAYJ',
  mercedes: 'SATM',
  'jujuy universidad nacional': '87043',
  'santa rosa del conlara': 'SAOS',
  'santa fe': 'SAAV',
  'la quiaca': 'SASQ',
  'mount pleasant airport islas malvinas': 'EGYP',
};
/** El SMN informa esta estación pero no está en su lista: ubicación según la lista de estaciones de la NOAA. */
const MALVINAS: FichaSmn = { oaci: 'EGYP', nombre: 'Mount Pleasant (Islas Malvinas)', lon: -58.448, lat: -51.82, alt: 70 };

export function leerLista(txt: string): Map<string, FichaSmn> {
  const out = new Map<string, FichaSmn>();
  for (const l of txt.split(/\r?\n/)) {
    const m = /^(.{31}).*?\s(-?\d+)\s+(\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s+(\d{5})(?:\s+([A-Z]{4}))?\s*$/.exec(l);
    if (!m) continue;
    const g = (d: string, min: string) => Math.round((d.startsWith('-') ? -1 : 1) * (Math.abs(Number(d)) + Number(min) / 60) * 1e4) / 1e4;
    const f: FichaSmn = { oaci: m[8] ?? m[7], nombre: m[1].trim(), lat: g(m[2], m[3]), lon: g(m[4], m[5]), alt: Number(m[6]) };
    out.set(clave(f.nombre), f);
    out.set(f.oaci, f);
  }
  if (out.size) out.set(MALVINAS.oaci, MALVINAS);
  else throw new Error('Cambió el formato de la lista de estaciones del SMN');
  return out;
}

const ficha = (nombre: string, lista: Map<string, FichaSmn>) => {
  const k = clave(nombre);
  return lista.get(ALIAS[k] ?? k) ?? null;
};

/** FECHA HORA TEMP HUM PNM DD FF NOMBRE (hora argentina, presión al nivel del mar, viento en km/h). */
export function leerHorario(txt: string, lista: Map<string, FichaSmn>): Map<string, PuntoHist[]> {
  const out = new Map<string, PuntoHist[]>();
  for (const l of txt.split(/\r?\n/)) {
    // Ancho fijo; un dato que falta viene en blanco.
    const m = /^\s*(\d{2})(\d{2})(\d{4})(.{6})(.{6})(.{5})(.{8})(.{5})(.{5})\s+(\S.*?)\s*$/.exec(l);
    const f = m && ficha(m[10], lista);
    if (!m || !f) continue;
    const t = Date.parse(`${m[3]}-${m[2]}-${m[1]}T${m[4].trim().padStart(2, '0')}:00:00-03:00`);
    if (!Number.isFinite(t)) continue;
    const id = `smn-${f.oaci}`;
    const xs = out.get(id) ?? [];
    xs.push([t, temp(m[5].trim()), hum(m[6].trim()), val(m[9].trim(), 0, 300), null, null, hpa(m[7].trim())]);
    out.set(id, xs);
  }
  return out;
}

/** FECHA TMAX TMIN NOMBRE → por estación, [día, máxima, mínima]. */
export function leer365(txt: string, lista: Map<string, FichaSmn>): Map<string, [string, number | null, number | null][]> {
  const out = new Map<string, [string, number | null, number | null][]>();
  const ids = new Map<string, string | null>();
  for (const l of txt.split(/\r?\n/)) {
    const m = /^(\d{2})(\d{2})(\d{4})\s(.{5})\s(.{5})\s(.+?)\s*$/.exec(l);
    if (!m) continue;
    let id = ids.get(m[6]);
    if (id === undefined) {
      const f = ficha(m[6], lista);
      ids.set(m[6], (id = f ? `smn-${f.oaci}` : null));
    }
    if (!id) continue;
    const xs = out.get(id) ?? [];
    xs.push([`${m[3]}-${m[2]}-${m[1]}`, temp(m[4].trim()), temp(m[5].trim())]);
    out.set(id, xs);
  }
  // El archivo viene del día más nuevo al más viejo.
  for (const xs of out.values()) xs.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return out;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const VIENTO: Record<string, number> = { norte: 0, noreste: 45, este: 90, sudeste: 135, sur: 180, sudoeste: 225, oeste: 270, noroeste: 315 };

/** Nombre;fecha;hora;cielo;visibilidad;temperatura;sensación térmica;humedad;viento (rumbo y km/h);presión en la estación */
export function leerTiempo(txt: string, lista: Map<string, FichaSmn>): EstacionMeteo[] {
  const out: EstacionMeteo[] = [];
  let filas = 0;
  for (const l of txt.split(/\r?\n/)) {
    const c = l.split(';').map((x) => x.trim());
    const f = /^(\d{1,2})-([a-z]+)-(\d{4})$/i.exec(c[1] ?? '');
    const mes = f ? MESES.indexOf(f[2].toLowerCase().replace('setiembre', 'septiembre')) : -1;
    if (c.length < 10 || !f || mes < 0 || !/^\d{1,2}:\d{2}$/.test(c[2])) continue;
    filas++;
    const k = clave(c[0]);
    const e = lista.get(ALIAS[k] ?? k);
    if (!e) continue; // sin coordenadas publicadas no se puede ubicar
    const v = /^(.*?)\s+(\d+)$/.exec(c[8]);
    const calma = /^calma/i.test(c[8]);
    // Hora oficial argentina (UTC−3 todo el año).
    const t = new Date(`${f[3]}-${String(mes + 1).padStart(2, '0')}-${f[1].padStart(2, '0')}T${c[2].padStart(5, '0')}:00-03:00`);
    if (Number.isNaN(t.getTime())) continue;
    out.push({
      id: `smn-${e.oaci}`,
      red: 'SMN',
      pais: 'AR',
      nombre: c[0],
      lon: e.lon,
      lat: e.lat,
      alt: e.alt,
      t: t.toISOString(),
      temp: temp(c[5]),
      rocio: null,
      st: temp(c[6]),
      hum: hum(c[7]),
      viento: calma ? 0 : val(v?.[2], 0, 300),
      dir: grados(VIENTO[(v?.[1] ?? '').toLowerCase()]),
      rafaga: null,
      presion: hpa(c[9].split('/')[0]),
      presionEn: 'est',
      lluvia: null,
      cielo: c[3] || null,
    });
  }
  if (!filas) throw new Error('Cambió el formato del tiempo presente del SMN');
  return out;
}
