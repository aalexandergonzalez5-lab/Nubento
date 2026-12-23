/**
 * Mapas por nivel de la sinóptica: viento a distintas alturas, energía, humedad y lo demás que se mira en una carta. Los
 * valores son del ECMWF cada 3 h (server/providers/sinoptica/mapas.ts); el viento medido, del GOES-19 (goes/vientos.ts).
 */
import { CAPE_STOPS } from './inestabilidad.ts';
import { N } from './grilla.ts';

/** Lo que se guarda de cada hora, en este orden, como enteros de 16 bits: valor × escala. Sin dato: SIN. */
export const PARTES = {
  u10: 5, v10: 5, u925: 5, v925: 5, u850: 5, v850: 5, u700: 5, v700: 5, u500: 5, v500: 5, u250: 5, v250: 5,
  t850: 5, t500: 5, gh500: 1, rocio: 5, agua: 5, cape: 0.1, giro: 5,
} as const;
export type Parte = keyof typeof PARTES;
export const ORDEN = Object.keys(PARTES) as Parte[];
export const SIN = -32768;
export const BYTES = N * 2;
export const PASO_H = 3;

export type CampoId = 'v10' | 'v925' | 'v850' | 'v700' | 'v500' | 'v250' | 'cape' | 'cizalla' | 'temp850' | 'alt500' | 'rocio' | 'agua' | 'giro' | 'chorro';
export interface CampoInfo {
  /** Nombre en la barra y las referencias. */
  nombre: string;
  /** En la fila de alturas (solo los de viento). */
  corto?: string;
  unidad: string;
  /** Qué partes baja el mapa. */
  partes: Parte[];
  /** Escala: valor y color. Debajo del primero (transparente) no se pinta. */
  escala: [number, string][];
  marcas: number[];
  /** Presiones (hPa) que cuentan como ese nivel, para el viento medido por satélite. */
  hPa?: [centro: number, desde: number, hasta: number];
  que: string;
}
/** Colores del viento: los mismos en todos los niveles, con la escala de cada altura. */
const viento = (a: number, b: number): [number, string][] => ['#99f6e400', '#2dd4bfb0', '#0ea5e9d0', '#6366f1e0', '#a21cafe8', '#fb7185f0'].map((c, i) => [Math.round((a + ((b - a) * i) / 5) / 5) * 5, c]);

export const CAMPOS: Record<CampoId, CampoInfo> = {
  v10: { nombre: 'Viento en el suelo', corto: 'Suelo', unidad: 'km/h', partes: ['u10', 'v10'], escala: viento(15, 90), marcas: [30, 50, 70], que: 'El que se siente, a 10 metros. No cuenta las ráfagas de las tormentas.' },
  v925: { nombre: 'Viento a 925 hPa', corto: '925', unidad: 'km/h', partes: ['u925', 'v925'], escala: viento(20, 120), marcas: [40, 70, 100], hPa: [925, 888, 1000], que: 'A unos 750 metros. Acá se ve la humedad que llega desde el norte.' },
  v850: { nombre: 'Viento a 850 hPa', corto: '850', unidad: 'km/h', partes: ['u850', 'v850'], escala: viento(25, 125), marcas: [40, 80, 120], hPa: [850, 775, 888], que: 'A unos 1500 metros. Si sopla fuerte del norte, trae aire cálido y húmedo: el combustible de las tormentas.' },
  v700: { nombre: 'Viento a 700 hPa', corto: '700', unidad: 'km/h', partes: ['u700', 'v700'], escala: viento(30, 155), marcas: [50, 100, 150], hPa: [700, 600, 775], que: 'A unos 3000 metros. Da una idea de hacia dónde se mueven las tormentas.' },
  v500: { nombre: 'Viento a 500 hPa', corto: '500', unidad: 'km/h', partes: ['u500', 'v500'], escala: viento(40, 190), marcas: [50, 100, 150], hPa: [500, 400, 600], que: 'A unos 5500 metros, la mitad de la atmósfera. Muestra las ondas que traen los cambios de tiempo.' },
  v250: { nombre: 'Viento a 250 hPa', corto: '250', unidad: 'km/h', partes: ['u250', 'v250'], escala: viento(80, 280), marcas: [100, 180, 260], hPa: [250, 175, 325], que: 'A unos 10 km, donde está la corriente en chorro.' },
  cape: { nombre: 'Energía (CAPE)', unidad: 'J/kg', partes: ['cape'], escala: [[100, '#fef3c700'], ...CAPE_STOPS.slice(1)], marcas: [500, 1500, 3000], que: 'El combustible de las tormentas: con más energía pueden crecer más, si algo las dispara. Que haya mucha no quiere decir que vaya a haber tormenta.' },
  cizalla: { nombre: 'Cizalladura 0–6 km', unidad: 'km/h', partes: ['u10', 'v10', 'u500', 'v500'], escala: [[35, '#fde68a00'], [55, '#fcd34dc0'], [75, '#f97316d8'], [100, '#db2777e4'], [140, '#6b21a8f0']], marcas: [55, 75, 100], que: 'Cuánto cambia el viento entre el suelo y unos 6 km. Con mucha, y con energía, las tormentas se organizan y duran más. Las flechas marcan hacia dónde cambia.' },
  temp850: { nombre: 'Temperatura a 850 hPa', unidad: '°C', partes: ['t850'], escala: [[-20, '#4338cad0'], [-8, '#3b82f6d0'], [2, '#67e8f9c8'], [10, '#d9f99db0'], [16, '#fde047c8'], [22, '#f97316d8'], [30, '#be123ce4']], marcas: [-10, 0, 10, 20], que: 'A unos 1500 metros: separa las masas de aire cálido y frío. No es la temperatura que se siente abajo.' },
  alt500: { nombre: 'Vaguadas a 500 hPa', unidad: '°C', partes: ['t500', 'gh500'], escala: [[-40, '#5b21b6d8'], [-30, '#4f46e5d0'], [-22, '#38bdf8c8'], [-14, '#a7f3d0b8'], [-8, '#fde68ac0'], [-3, '#fb923cd0']], marcas: [-35, -25, -15, -5], que: 'El color es la temperatura a unos 5500 metros; las líneas, la altura de ese nivel en metros. Donde las líneas se hunden hacia el norte hay una vaguada: adelante de ella el aire suele subir y se arma el mal tiempo.' },
  rocio: { nombre: 'Punto de rocío', unidad: '°C', partes: ['rocio'], escala: [[8, '#bef26400'], [13, '#a3e635b0'], [17, '#22c55ed0'], [21, '#0891b2e0'], [26, '#1e3a8af0']], marcas: [12, 16, 20, 24], que: 'La humedad cerca del suelo. Arriba de 18° se siente pesado y hay humedad de sobra para tormentas.' },
  agua: { nombre: 'Agua en el aire', unidad: 'mm', partes: ['agua'], escala: [[15, '#a5f3fc00'], [27, '#22d3eeb0'], [40, '#2563ebd4'], [55, '#7e22cee8'], [70, '#f0abfcf4']], marcas: [20, 35, 50, 65], que: 'Toda la humedad que hay desde el suelo hasta arriba. Con mucha, las tormentas pueden dejar más lluvia.' },
  giro: { nombre: 'Vorticidad a 500 hPa', unidad: '10⁻⁵/s', partes: ['giro', 'gh500'], escala: [[2, '#fde68a00'], [5, '#fbbf24c0'], [10, '#ea580cd8'], [16, '#b91c1ce8'], [26, '#4c0519f0']], marcas: [5, 10, 15, 20], que: 'Dónde gira el aire en altura en el sentido de las bajas. Delante de cada mancha el aire tiende a subir.' },
  chorro: { nombre: 'Corriente en chorro', unidad: 'km/h', partes: ['u250', 'v250'], escala: [[100, '#7c3aed00'], [145, '#7c3aed90'], [190, '#c026d3c4'], [235, '#f43f5ed8'], [280, '#fb923ce4'], [340, '#fef08af0']], marcas: [150, 200, 250, 300], hPa: [250, 175, 325], que: 'El río de viento a unos 10 km de altura. Las líneas van por donde corre y son más gruesas donde sopla más. Empuja los frentes y ayuda a que las tormentas crezcan y se organicen.' },
};
export const NIVELES: CampoId[] = ['v10', 'v925', 'v850', 'v700', 'v500', 'v250'];
export const esViento = (c: CampoId | null): boolean => !!c && (c === 'chorro' || NIVELES.includes(c));
export const KMH = 3.6;

const hex = (c: string) => [1, 3, 5, 7].map((i) => (i < c.length ? parseInt(c.slice(i, i + 2), 16) : 230));
/** Color RGBA de un valor; transparente debajo de la escala si empieza transparente. */
export function colorCampo(e: [number, string][], v: number): number[] {
  if (v <= e[0][0]) return hex(e[0][1]);
  for (let i = 1; i < e.length; i++)
    if (v <= e[i][0]) {
      const f = (v - e[i - 1][0]) / (e[i][0] - e[i - 1][0]), a = hex(e[i - 1][1]), b = hex(e[i][1]);
      return a.map((x, k) => Math.round(x + (b[k] - x) * f));
    }
  return hex(e[e.length - 1][1]);
}

/** Vientos medidos por el satélite: lon, lat, m/s, de dónde viene (°) y hPa. */
export type VientoMedido = [lon: number, lat: number, ms: number, dir: number, hPa: number];
export interface VientosResponse {
  /** Hora de las imágenes (ms); null: no hay de esa hora. */
  t: number | null;
  v: VientoMedido[];
}
