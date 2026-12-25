/**
 * Buscar una localidad por nombre (para elegir tu lugar sin compartir la ubicación). Se busca acá, en el servidor
 * de Nubento: lo que se escribe no va a ningún otro servicio.
 * Datos: Argentina, localidades censales del INDEC publicadas por Georef (datos.gob.ar, CC BY 4.0), con su centroide. Chile, Uruguay,
 * Paraguay y el sur de Brasil: GeoNames (CC BY 4.0), hecho con scripts/build-vecinas.mjs.
 */
import data from '../data/localidades.json' with { type: 'json' };
import vecinas from '../data/vecinas.json' with { type: 'json' };

export const FUENTE_LUGARES = 'Argentina: localidades censales del INDEC vía Georef (datos.gob.ar), CC BY 4.0. Países vecinos: GeoNames (geonames.org), CC BY 4.0';

export interface Lugar {
  nombre: string;
  provincia: string;
  departamento: string;
  lat: number;
  lon: number;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const LIST = (data.localidades as [string, string, string, number, number][]).map(([nombre, provincia, departamento, lat, lon]) => ({
  l: { nombre, provincia, departamento, lat, lon } as Lugar,
  n: norm(nombre),
  wfull: ` ${norm(`${nombre} ${departamento} ${provincia}`)}`,
}));

const PAIS: Record<string, string> = { CL: 'Chile', UY: 'Uruguay', PY: 'Paraguay', BR: 'Brasil' };
/** De los países vecinos. `v`: tamaño, de 0 (paraje) a 3 (100.000 habitantes o más). */
const VECINAS = (vecinas.grupos as unknown as [string, string, string, [string, number, number, number][]][]).flatMap(([pais, region, departamento, xs]) => {
  const cola = ` ${norm(`${departamento} ${region} ${PAIS[pais]}`)}`;
  return xs.map(([nombre, lat, lon, v]) => {
    const n = norm(nombre);
    return { l: { nombre, provincia: n === norm(region) ? PAIS[pais]! : `${region}, ${PAIS[pais]}`, departamento, lat, lon } as Lugar, n, wfull: ` ${n}${cola}`, v };
  });
});
/** La localidad vecina más cercana a un punto, a 20 km o menos (una ciudad a menos de 8 km gana a un paraje de al lado). */
const RUMBO8 = ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
/** Dónde queda un punto en el campo: «Cerca de X, Provincia» o «A 40 km al sur de X, Provincia». null: a más de 120 km de todo lo que conocemos. */
export function dondeQueda(lon: number, lat: number): string | null {
  const k = Math.cos((lat * Math.PI) / 180) * 111.32;
  let mejor: Lugar | null = null, d = 120;
  for (const { l } of [...LIST, ...VECINAS]) {
    if (Math.abs(l.lat - lat) > 1.1) continue;
    const q = Math.hypot((l.lat - lat) * 110.57, (l.lon - lon) * k);
    if (q < d) (d = q), (mejor = l);
  }
  if (!mejor) return null;
  const n = `${mejor.nombre}, ${mejor.provincia}`;
  return d <= 12 ? `Cerca de ${n}` : `A ${Math.round(d / 5) * 5} km al ${RUMBO8[Math.round(((Math.atan2((lon - mejor.lon) * k, (lat - mejor.lat) * 110.57) * 180) / Math.PI + 360) / 45) % 8]} de ${n}`;
}
export function vecinaDe(lon: number, lat: number): Lugar | null {
  const k = Math.cos((lat * Math.PI) / 180) * 111.32;
  let mejor: Lugar | null = null, d = 20;
  for (const { l, v } of VECINAS) {
    if (Math.abs(l.lat - lat) > 0.2) continue;
    const km = Math.hypot((l.lat - lat) * 110.57, (l.lon - lon) * k), x = v >= 2 && km <= 8 ? km / 8 : km;
    if (km <= 20 && x < d) (d = x), (mejor = l);
  }
  return mejor;
}

/** Nombres comunes que no están en la lista tal cual. */
const ALIAS: Record<string, string> = { 'santiago de chile': 'santiago', 'puerto alegre': 'porto alegre', caba: 'ciudad autonoma de buenos aires', 'capital federal': 'ciudad autonoma de buenos aires' };
/** Solo para ordenar: las ciudades grandes primero (Mar del Plata antes que Mar del Sur). */
export const GRANDES = [
  'Ciudad Autónoma de Buenos Aires', 'Córdoba', 'Rosario', 'Mendoza', 'San Miguel de Tucumán', 'La Plata', 'Mar del Plata', 'Salta', 'Santa Fe',
  'San Juan', 'Resistencia', 'Neuquén', 'Santiago del Estero', 'Corrientes', 'Posadas', 'Bahía Blanca', 'Paraná', 'San Salvador de Jujuy',
  'Formosa', 'San Luis', 'La Rioja', 'Río Cuarto', 'Comodoro Rivadavia', 'San Fernando del Valle de Catamarca', 'Concordia',
  'San Nicolás de los Arroyos', 'Tandil', 'Villa María', 'San Rafael', 'Santa Rosa', 'Trelew', 'Rawson', 'Viedma', 'Río Gallegos',
  'Ushuaia', 'San Carlos de Bariloche', 'Rafaela', 'Junín', 'Pergamino', 'Olavarría', 'Venado Tuerto', 'Gualeguaychú', 'San Francisco',
];
const BIG = new Set(GRANDES.map(norm));

export const esGrande = (nombre: string) => BIG.has(norm(nombre));

const CABECERA = new Set(LIST.filter((x) => BIG.has(x.n) || norm(x.l.departamento) === x.n).map((x) => x.l));
/** Las localidades a `km` o menos de un punto. */
export function cercaDe(lon: number, lat: number, km: number): (Lugar & { cabecera: boolean })[] {
  const k = Math.cos((lat * Math.PI) / 180) * 111.32;
  return LIST.filter(({ l }) => ((l.lat - lat) * 110.57) ** 2 + ((l.lon - lon) * k) ** 2 <= km * km).map(({ l }) => ({ ...l, cabecera: CABECERA.has(l) }));
}
/** Las ciudades grandes, con su punto. */
export const ciudadesGrandes = (): Lugar[] => GRANDES.map((n) => buscar(n, 1)[0]).filter(Boolean);

/** Hasta `max` localidades que coinciden con lo escrito (primero las que empiezan igual). */
export function buscar(q: string, max = 12): Lugar[] {
  const nq = norm(q);
  const words = (ALIAS[nq] ?? nq).split(' ').filter(Boolean);
  if (!words.length || words.join('').length < 2) return [];
  const first = words[0], all = words.join(' ');
  const scored: { l: Lugar; s: number }[] = [];
  for (const x of [...LIST, ...VECINAS]) {
    // Todas las palabras tienen que estar al principio de alguna palabra (del nombre, el departamento o la provincia):
    // «mar del» no trae Catamarca.
    if (!words.every((w) => x.wfull.includes(' ' + w))) continue;
    let s = 0;
    if (x.n === all) s += 100;
    else if (x.n.startsWith(all)) s += 60;
    else if (x.n.startsWith(first)) s += 40;
    else if (x.n.includes(first)) s += 20;
    // Las cabeceras (mismo nombre que su departamento) suelen ser las ciudades que se buscan.
    // De los vecinos, por cuánta gente vive. A igual nombre y tamaño, primero la de Argentina.
    if ('v' in x) s += Number(x.v) * 10 - 12;
    else {
      if (norm(x.l.departamento) === x.n) s += 10;
      if (BIG.has(x.n)) s += 30;
    }
    s -= x.n.length / 100;
    scored.push({ l: x.l, s });
  }
  return scored.sort((a, b) => b.s - a.s).slice(0, max).map((x) => x.l);
}
