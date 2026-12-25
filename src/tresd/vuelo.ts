/** Volar por el mapa: dónde está el ojo y cómo se mueve con los dedos, la palanca y los botones. Solo cuentas. */
import { SAT_REGION } from '../../shared/satelite.ts';

/** Ojo (grados, y km de alto como se ve, ya estirado), para dónde mira (rumbo) y cuánto sube o baja la mirada. */
export interface Ojo { lon: number; lat: number; z: number; az: number; alt: number }

const KM = 111.32, RAD = Math.PI / 180;
/** Parado en el suelo, y lo más alto que se llega. */
export const SUELO_KM = 0.02, ARRIBA_KM = 7500;
export const CAMPO = 50;
const lim = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const suave = (a: number, b: number, x: number) => { const f = lim((x - a) / (b - a), 0, 1); return f * f * (3 - 2 * f); };

/** Cuánto se estira la altura: nada parado en el suelo y algo más del triple desde el aire. Una tormenta mide 17 km de alto y 300 de ancho: a escala real se ve como una chapa. */
export const ESTIRA = 3.2;
export const estirar = (z: number) => 1 + (ESTIRA - 1) * suave(1, 45, z);
/** Desde acá para abajo un dedo mira para todos lados; más arriba, arrastra el mapa. */
export const CERCA_KM = 500;
/** Cuántos grados gira la mirada con una pasada del dedo de punta a punta de la pantalla. */
const GIRO = 80;
export const enSuelo = (z: number) => z < 1.2;

export function limitar(o: Ojo): Ojo {
  o.z = lim(o.z, SUELO_KM, ARRIBA_KM);
  o.lon = lim(o.lon, SAT_REGION.w - 4, SAT_REGION.e + 4);
  // De lejos se mira desde el sur: ahí se puede salir más de la zona.
  o.lat = lim(o.lat, SAT_REGION.s - 4 - Math.min(28, o.z / 60), SAT_REGION.n + 4 + Math.min(20, o.z / 90));
  o.alt = lim(o.alt, -89, 89);
  o.az = (o.az + 720) % 360;
  return o;
}
/** Km para adelante y para la derecha, sin cambiar la altura. */
export function correr(o: Ojo, adelante: number, derecha: number) {
  const a = o.az * RAD, e = Math.sin(a) * adelante + Math.cos(a) * derecha, n = Math.cos(a) * adelante - Math.sin(a) * derecha;
  o.lat = lim(o.lat + n / KM, -85, 85);
  o.lon += e / (KM * Math.max(0.15, Math.cos(o.lat * RAD)));
}
/** A cuántos km, por el suelo, queda lo que está en el centro de la pantalla. */
export const alCentro = (o: Ojo) => (o.alt < -4 ? Math.min(o.z / Math.tan(-o.alt * RAD), o.z * 7 + 2) : o.z * 3 + 2);

/** Arrastrar el mapa: lo que está debajo del dedo lo sigue. `px`: alto de la pantalla. */
export function arrastrar(o: Ojo, dx: number, dy: number, px: number) {
  const d = Math.hypot(alCentro(o), o.z), k = (2 * d * Math.tan((CAMPO / 2) * RAD)) / px;
  correr(o, (dy * k) / Math.max(0.35, Math.sin(-Math.min(o.alt, -4) * RAD)), -dx * k);
  limitar(o);
}
export function girar(o: Ojo, dx: number, dy: number, px: number) {
  o.az -= (dx * GIRO) / px;
  o.alt += (dy * GIRO) / px;
  limitar(o);
}
/** La mirada que va con cada altura: desde arriba, para abajo; al llegar al suelo, para el cielo. */
export const miradaDe = (z: number) => 6 - 42 * lim(Math.log(z / 0.15) / Math.log(60 / 0.15), 0, 1);
/** Acercarse (k < 1) o alejarse hacia lo que está en el centro. Cerca del suelo la mirada se levanta sola, salvo que la persona ya la haya movido (`libre`). */
export function acercar(o: Ojo, k: number, libre = false) {
  const h = o.alt < -4 ? alCentro(o) : 0, z = lim((o.z + 0.15) * k - 0.15, SUELO_KM, ARRIBA_KM);
  if (z !== o.z || k > 1) correr(o, (1 - (z + 0.15) / (o.z + 0.15)) * h, 0);
  if (!libre && Math.min(z, o.z) < 60) o.alt += (miradaDe(z) - o.alt) * (1 - Math.exp(-Math.abs(Math.log(k)) * 1.6));
  o.z = z;
  limitar(o);
}
/** Subir o bajar derecho. */
export function elevar(o: Ojo, k: number, libre = false) {
  const z = lim((o.z + 0.15) * k - 0.15, SUELO_KM, ARRIBA_KM);
  if (!libre && z !== o.z && Math.min(z, o.z) < 60) o.alt += (miradaDe(z) - o.alt) * (1 - Math.exp(-Math.abs(Math.log(k)) * 1.6));
  o.z = z;
  limitar(o);
}
/** Volar para donde se mira: adelante (sube o baja con la mirada) y de costado, en km. */
export function volar(o: Ojo, adelante: number, derecha: number) {
  const a = o.alt * RAD;
  correr(o, adelante * Math.cos(a), derecha);
  o.z += adelante * Math.sin(a);
  limitar(o);
}
/** Km por segundo con la palanca a fondo: cuanto más alto, más rápido. */
export const velocidad = (z: number) => 1 + z * 0.5;

/** Desde dónde se ve bien un lugar: `d` km antes, a `z` km de alto, mirándolo (a `h` km de alto). */
export function mirando(lon: number, lat: number, az: number, d: number, z: number, h = 0): Ojo {
  const o: Ojo = { lon, lat, z, az, alt: Math.atan2(h * estirar(z) - z, d) / RAD };
  correr(o, -d, 0);
  return limitar(o);
}
/** Un viaje de `a` a `b` (k de 0 a 1): sube y baja parejo, y si es lejos se eleva en el medio. */
export function viaje(a: Ojo, b: Ojo, k: number): Ojo {
  const f = suave(0, 1, k), l = (x: number, y: number) => x + (y - x) * f, lejos = Math.hypot((b.lon - a.lon) * KM * Math.cos(a.lat * RAD), (b.lat - a.lat) * KM), lz = (z: number) => Math.log(z + 0.3);
  const alza = Math.max(0, lejos * 0.35 - Math.max(a.z, b.z)) * Math.sin(Math.PI * f);
  // Al bajar o subir mucho, el lugar se acomoda cuando se está alto.
  const sube = b.z > a.z * 4 ? f ** 1.6 : b.z * 4 < a.z ? 1 - (1 - f) ** 1.8 : f;
  return limitar({ lon: a.lon + (b.lon - a.lon) * sube, lat: a.lat + (b.lat - a.lat) * sube, z: Math.exp(l(lz(a.z), lz(b.z))) - 0.3 + alza, az: a.az + (((b.az - a.az + 540) % 360) - 180) * f, alt: l(a.alt, b.alt) });
}
/** Toda la zona a la vista, con el norte arriba. */
export const todo = (aspecto: number): Ojo => ({ lon: -61.5, lat: -45, z: aspecto < 1 ? 6300 : 4700, az: 0, alt: aspecto < 1 ? -83 : -81 });

/** Ciudades para ubicarse, de la más importante a la menos: nombre, lon, lat y nivel. */
export const CIUDADES: [string, number, number, 1 | 2 | 3][] = [
  ['Buenos Aires', -58.38, -34.61, 1], ['Santiago', -70.65, -33.45, 1], ['Montevideo', -56.18, -34.9, 1], ['Asunción', -57.58, -25.28, 1], ['Córdoba', -64.19, -31.42, 1], ['Porto Alegre', -51.22, -30.03, 1],
  ['Mendoza', -68.84, -32.89, 1], ['Salta', -65.41, -24.79, 1], ['Neuquén', -68.06, -38.95, 1], ['Comodoro Rivadavia', -67.5, -45.86, 1], ['Ushuaia', -68.3, -54.8, 1], ['Curitiba', -49.27, -25.43, 1], ['Antofagasta', -70.4, -23.65, 1], ['Resistencia', -58.99, -27.45, 1],
  ['Rosario', -60.65, -32.95, 2], ['Santa Fe', -60.7, -31.63, 2], ['Paraná', -60.52, -31.73, 3], ['Bahía Blanca', -62.27, -38.72, 2], ['Mar del Plata', -57.56, -38, 2], ['La Plata', -57.95, -34.92, 3], ['Tucumán', -65.21, -26.82, 2], ['Santiago del Estero', -64.26, -27.79, 2], ['Catamarca', -65.78, -28.47, 3], ['La Rioja', -66.86, -29.41, 2],
  ['San Juan', -68.54, -31.54, 2], ['San Luis', -66.34, -33.3, 2], ['Santa Rosa', -64.29, -36.62, 2], ['Jujuy', -65.3, -24.19, 3], ['Formosa', -58.18, -26.18, 2], ['Corrientes', -58.83, -27.48, 3], ['Posadas', -55.9, -27.37, 2], ['Viedma', -63, -40.81, 2], ['Rawson', -65.1, -43.3, 2], ['Río Gallegos', -69.22, -51.62, 2],
  ['Bariloche', -71.3, -41.13, 2], ['Río Cuarto', -64.35, -33.13, 3], ['Concordia', -58.02, -31.39, 3], ['Junín', -60.95, -34.59, 3], ['Tandil', -59.13, -37.32, 3], ['San Rafael', -68.33, -34.61, 3], ['Esquel', -71.32, -42.91, 3], ['Olavarría', -60.32, -36.89, 3], ['Venado Tuerto', -61.97, -33.75, 3], ['Rafaela', -61.49, -31.25, 3],
  ['Salto', -57.96, -31.38, 3], ['Tacuarembó', -55.98, -31.72, 3], ['Punta del Este', -54.95, -34.96, 3], ['Ciudad del Este', -54.61, -25.51, 2], ['Encarnación', -55.87, -27.33, 3], ['Concepción', -73.05, -36.83, 2], ['Temuco', -72.59, -38.74, 2], ['Puerto Montt', -72.94, -41.47, 2], ['La Serena', -71.25, -29.9, 2], ['Punta Arenas', -70.92, -53.16, 2],
  ['Florianópolis', -48.55, -27.6, 2], ['Pelotas', -52.34, -31.77, 2], ['Santa Maria', -53.81, -29.69, 2], ['Uruguaiana', -57.09, -29.76, 3], ['Chapecó', -52.62, -27.1, 2], ['Londrina', -51.16, -23.31, 2], ['Foz do Iguaçu', -54.58, -25.55, 3],
];
/** Hasta qué nivel de ciudad se nombra a esa altura. */
export const nivel = (z: number) => (z > 1100 ? 1 : z > 420 ? 2 : 3);
