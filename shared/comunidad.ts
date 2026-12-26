/** Comunidad de Nubento: cuentas, gente en el mapa y chat. Lo que comparten la página y el servidor. */
export const TERMINOS_VERSION = 1;
/** Términos de quien solo tiene cuenta, con el chat y el mapa apagados. Al prenderlos se piden los de arriba, con el «+18». */
export const TERMINOS_CUENTA = 103;
export const TEXTO_MAX = 500;
/** Con tantos mensajes frenados por el filtro, no se puede escribir más ni usar la ubicación. */
export const FALTAS_MAX = 10;
export const NOMBRE_MIN = 3;
export const NOMBRE_MAX = 24;
export const MOTIVOS = ['Acoso o amenazas', 'Contenido sexual', 'Es menor de 18', 'Alerta falsa', 'Spam o estafa', 'Otra cosa'] as const;

/** Un grupo por región. */
export const REGIONES = [
  ['ar-noa', 'Argentina', 'Noroeste'], ['ar-nea', 'Argentina', 'Noreste'], ['ar-cuyo', 'Argentina', 'Cuyo'], ['ar-centro', 'Argentina', 'Centro y Litoral'], ['ar-bsas', 'Argentina', 'Buenos Aires, CABA y La Pampa'], ['ar-pat', 'Argentina', 'Patagonia'],
  ['cl-norte', 'Chile', 'Norte'], ['cl-centro', 'Chile', 'Centro'], ['cl-sur', 'Chile', 'Sur y Austral'],
  ['uy-norte', 'Uruguay', 'Norte'], ['uy-sur', 'Uruguay', 'Sur'],
  ['py-chaco', 'Paraguay', 'Chaco'], ['py-ori', 'Paraguay', 'Oriental'],
  ['br-rs', 'Brasil', 'Rio Grande do Sul'], ['br-sc', 'Brasil', 'Santa Catarina'], ['br-pr', 'Brasil', 'Paraná'],
] as const;
export const regionOk = (r: unknown): r is string => REGIONES.some((x) => x[0] === r);
export const regionNombre = (r: string) => {
  const x = REGIONES.find((y) => y[0] === r);
  return x ? `${x[1]} · ${x[2]}` : '';
};

const PROV: [RegExp, string][] = [
  [/jujuy|salta|tucum|catamarca|la rioja|santiago del estero/i, 'ar-noa'], [/formosa|chaco|corrientes|misiones/i, 'ar-nea'], [/san juan|mendoza|san luis/i, 'ar-cuyo'],
  [/c[oó]rdoba|santa fe|entre r[ií]os/i, 'ar-centro'], [/buenos aires|la pampa/i, 'ar-bsas'], [/neuqu|r[ií]o negro|chubut|santa cruz|tierra del fuego/i, 'ar-pat'],
];
/** La región que se propone según dónde está; después cada uno elige. Fuera de Argentina es a grandes rasgos. */
export function regionDe(lon: number, lat: number, provincia: string | null): string | null {
  if (provincia) return PROV.find(([re]) => re.test(provincia))?.[1] ?? null;
  if (lat > -17.4 || lat < -56 || lon < -76 || lon > -47) return null;
  if (lon < -66.9 || (lat < -40 && lon < -71)) return lat > -32.2 ? 'cl-norte' : lat > -37 ? 'cl-centro' : 'cl-sur';
  // La frontera con Brasil baja de Artigas (-30,2; -57,6) al Chuy (-33,7; -53,4).
  if (lat > -35.2 && lon > -58.5 && lon < -53.3 && lat < -30.1 - Math.max(0, lon + 57) * 0.95) return lat > -32.8 ? 'uy-norte' : 'uy-sur';
  if (lat > -27.6 && lat < -19.2 && lon > -62.7 && lon < -54.6) return lon < -57.7 && lat > -25.3 ? 'py-chaco' : 'py-ori';
  if (lat < -22.5 && lon > -57.7) return lat > -26.2 ? 'br-pr' : lat > -29 && lon > -53.9 ? 'br-sc' : 'br-rs';
  return null;
}

export interface Persona {
  id: string;
  nombre: string;
  /** Versión de la foto; 0: sin foto. */
  foto: number;
}
export interface Yo extends Persona {
  region: string | null;
  bloqueados: Persona[];
  /** Juntó demasiados mensajes frenados: puede leer, pero no escribir ni aparecer o ver gente en el mapa. */
  limitado: boolean;
  /** Cambiaron los términos y todavía no aceptó los nuevos (solo cuentas). */
  nuevos?: true;
}
export interface EnMapa extends Persona {
  lat: number;
  lon: number;
  /** Cuándo mandó la posición (ms). */
  t: number;
}
export interface Mensaje {
  id: number;
  sala: string;
  de: Persona;
  txt: string;
  t: number;
}
export interface Charla {
  sala: string;
  /** null: el grupo de la región. */
  con: Persona | null;
  estado: 'ok' | 'pedido' | 'esperando';
  ultimo: { txt: string; t: number; mio: boolean } | null;
  sinLeer: number;
}
export interface EstadoComunidad {
  prendida: boolean;
  /** Chat, gente en el mapa y privados. Apagado: solo cuentas. */
  social: boolean;
  yo: Yo | null;
}
/** Cuenta limitada por el filtro, para PRIV. */
export interface Limitada {
  id: string;
  nombre: string;
  t: number;
}
export interface Denuncia {
  id: number;
  t: number;
  motivo: string;
  txt: string | null;
  mid: number | null;
  contra: Persona & { suspendido: boolean; existe: boolean };
  de: string;
  /** La foto de la cuenta denunciada, para poder revisarla. */
  img: string | null;
  /** Cuántas denuncias juntó de gente distinta. */
  total: number;
}
