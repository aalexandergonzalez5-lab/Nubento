/** Encuentra el lugar que nombra una pregunta. A diferencia de `buscar`, solo acepta si está seguro. */
import { cerca, norm, type LugarHallado } from '../../src/asistente/entender.ts';
import { GRANDES, buscar, esGrande } from './buscar.ts';

/** Ciudades de los países vecinos (y formas cortas) que no están en la lista del INDEC. */
const OTRAS: Record<string, [string, number, number]> = {
  montevideo: ['Montevideo', -34.9, -56.16], 'punta del este': ['Punta del Este', -34.96, -54.95], 'colonia del sacramento': ['Colonia del Sacramento', -34.46, -57.84], maldonado: ['Maldonado', -34.9, -54.95],
  paysandu: ['Paysandú', -32.32, -58.08], rivera: ['Rivera', -30.9, -55.55], tacuarembo: ['Tacuarembó', -31.71, -55.98], 'fray bentos': ['Fray Bentos', -33.13, -58.3],
  asuncion: ['Asunción', -25.28, -57.63], 'ciudad del este': ['Ciudad del Este', -25.51, -54.61], encarnacion: ['Encarnación', -27.33, -55.87],
  'santiago de chile': ['Santiago de Chile', -33.45, -70.67], valparaiso: ['Valparaíso', -33.05, -71.61], concepcion: ['Concepción (Chile)', -36.83, -73.05], temuco: ['Temuco', -38.74, -72.6], 'puerto montt': ['Puerto Montt', -41.47, -72.94], 'punta arenas': ['Punta Arenas', -53.16, -70.91],
  'porto alegre': ['Porto Alegre', -30.03, -51.23], florianopolis: ['Florianópolis', -27.6, -48.55], curitiba: ['Curitiba', -25.43, -49.27], 'foz do iguacu': ['Foz do Iguaçu', -25.55, -54.59],
  'buenos aires': ['Buenos Aires', -34.61, -58.39], caba: ['Buenos Aires', -34.61, -58.39], 'capital federal': ['Buenos Aires', -34.61, -58.39], tucuman: ['San Miguel de Tucumán', -26.82, -65.22], jujuy: ['San Salvador de Jujuy', -24.19, -65.3], catamarca: ['Catamarca', -28.47, -65.78], bariloche: ['San Carlos de Bariloche', -41.13, -71.3], iguazu: ['Puerto Iguazú', -25.6, -54.57], 'carlos paz': ['Villa Carlos Paz', -31.42, -64.5], mardel: ['Mar del Plata', -38, -57.55],
};

/** ¿Se parece a una ciudad conocida? Solo para proponerla, nunca para darla por hecha. */
export function parecida(q: string): string | null {
  const n = norm(q);
  if (n.length < 5) return null;
  return Object.values(OTRAS).map((o) => o[0]).concat(GRANDES).find((x) => cerca(n, norm(x))) ?? null;
}

export function lugarDe(q: string, seguro: boolean): LugarHallado | null {
  const n = norm(q);
  const o = Object.hasOwn(OTRAS, n) ? OTRAS[n] : null;
  if (o) return { nombre: o[0], lat: o[1], lon: o[2] };
  const l = buscar(q, 1)[0];
  if (!l || norm(l.nombre) !== n || (!seguro && !esGrande(l.nombre))) return null;
  // Hay muchas localidades que se llaman igual: con la provincia se ve cuál se tomó.
  return { nombre: esGrande(l.nombre) ? l.nombre : `${l.nombre}, ${l.provincia}`, lat: l.lat, lon: l.lon };
}
