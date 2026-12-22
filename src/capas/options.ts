/** Opciones del mapa de satélite y lluvia. Se guardan solo en este navegador. */
import { RR_HISTORY } from '../../shared/lluvia.ts';
import { PELIGROS, type PeligroId } from '../../shared/peligros.ts';
import type { Family } from './paletas.ts';
import { VISTAS, type Horas, type LluviaId, type NubesId, type VistaId } from './productos.ts';

export interface Opciones {
  /** Lluvia estimada por satélite. */
  lluvia: boolean;
  /** La del momento o la acumulada. */
  producto: LluviaId;
  /** Lluvia acumulada: ventana en horas. */
  acumHoras: Horas;
  /** Nubes del satélite GOES-19, debajo de la lluvia. */
  satelite: boolean;
  /** Nubes: foto de día e infrarrojo en grises de noche, topes fríos en colores, o vapor de agua. */
  satEstilo: NubesId;
  /** Tormentas por satélite: nubes de tormenta con rayos y topes que sobresalen (Bedka y otros 2010). */
  tormentasSat: boolean;
  /** Severo: qué se marca de cada tormenta (granizo, ráfagas, supercelda o altura del tope). */
  peligro: PeligroId | 'no';
  /** Megarrayos: recorrido de los rayos de 100 km o más (GLM). */
  megarrayos: boolean;
  /** Inestabilidad del satélite (CAPE del GOES-19, cielo despejado). */
  capeSat: boolean;
  /** Pantalla dividida: cantidad de paneles y qué muestran los paneles 2 a 4. */
  split: 1 | 2 | 4;
  splitVistas: VistaId[];
  /** Paleta elegida para la lluvia y para el acumulado. */
  palettes: Partial<Record<Family, string>>;
  /** Suavizado: interpola entre celdas en vez de mostrar cuadraditos. Es solo visual, no agrega información. */
  smooth: boolean;
  opacity: number;
  /** Minutos hacia atrás de la barra de tiempo (animación y arrastre). */
  minutes: (typeof RR_HISTORY)[number];
  /** Hacia dónde van las tormentas si siguen igual (estimado con la imagen anterior). Solo en el último cuadro. */
  nowcast: boolean;
  nowcastMin: 30 | 60;
  nowcastStyle: 'barras' | 'zona' | 'linea' | 'ambas';
  /** Datos junto a cada tormenta seguida: temperatura del tope, rumbo y velocidad. */
  nowcastEtiqueta: boolean;
  /** Rayos del satélite GOES-19. */
  rayos: boolean;
  /** Cuántos minutos hacia atrás. */
  rayosMin: 5 | 15 | 30 | 60;
  rayosSimbolo: 'rayo' | 'punto';
  rayosTam: 'chico' | 'normal' | 'grande' | 'enorme';
  /** Destello (anillo que se agranda) sobre los rayos de menos de 1 minuto. */
  rayosDestello: boolean;
  /** Densidad: en vez de cada rayo, cuántos cayeron en cada cuadro de 0,1° (~10 km) en la ventana. */
  rayosDensidad: boolean;
  /** 'mapa': al animar, los rayos muestran la misma hora que el cuadro. 'ahora': siempre los últimos. */
  rayosTiempo: 'mapa' | 'ahora';
  /** Horas de rayos que se guardan en este navegador para el historial (0 = no guardar; lo viejo se borra solo). */
  rayosGuardar: 0 | 1 | 6 | 24;
}

export const DEFAULT_OPTIONS: Opciones = {
  lluvia: true,
  producto: 'lluvia',
  acumHoras: 1,
  satelite: true,
  satEstilo: 'foto',
  tormentasSat: true,
  peligro: 'no',
  megarrayos: false,
  capeSat: false,
  split: 1,
  splitVistas: ['color', 'acumulado', 'vapor'],
  palettes: {},
  smooth: true,
  opacity: 0.8,
  minutes: 60,
  nowcast: true,
  nowcastMin: 60,
  nowcastStyle: 'ambas',
  nowcastEtiqueta: true,
  rayos: false,
  rayosMin: 15,
  rayosSimbolo: 'rayo',
  rayosTam: 'normal',
  rayosDestello: true,
  rayosDensidad: false,
  rayosTiempo: 'mapa',
  rayosGuardar: 6,
};

/** Tiempo entre cuadros de la animación (ms): rápida, sin opción. */
export const FRAME_MS = 320;

const KEY = 'nb.capas';
/** Donde se guardaban antes de que el mapa pasara a ser de satélite: se aprovecha lo que sigue existiendo. */
const VIEJA = 'nb.radar';

/** Valores permitidos de las opciones que se eligen de una lista. */
const LISTAS: { [K in keyof Opciones]?: readonly Opciones[K][] } = {
  producto: ['lluvia', 'acumulado'],
  acumHoras: [1, 3, 24],
  peligro: ['no', ...PELIGROS],
  satEstilo: ['foto', 'color', 'vapor'],
  split: [1, 2, 4],
  minutes: RR_HISTORY,
  nowcastMin: [30, 60],
  nowcastStyle: ['barras', 'zona', 'linea', 'ambas'],
  rayosMin: [5, 15, 30, 60],
  rayosSimbolo: ['rayo', 'punto'],
  rayosTam: ['chico', 'normal', 'grande', 'enorme'],
  rayosTiempo: ['mapa', 'ahora'],
  rayosGuardar: [0, 1, 6, 24],
};

/** Opciones válidas a partir de lo guardado: lo que no existe o no vale queda en su valor inicial. */
export function limpiar(v: unknown): Opciones {
  const o = { ...DEFAULT_OPTIONS } as Opciones;
  if (!v || typeof v !== 'object') return o;
  const g = v as Record<string, unknown>;
  for (const k of Object.keys(DEFAULT_OPTIONS) as (keyof Opciones)[]) {
    const x = g[k], lista = LISTAS[k] as readonly unknown[] | undefined;
    if (x === undefined || (lista ? !lista.includes(x) : typeof x !== typeof DEFAULT_OPTIONS[k])) continue;
    (o as unknown as Record<string, unknown>)[k] = x;
  }
  o.opacity = Math.min(1, Math.max(0.2, o.opacity || DEFAULT_OPTIONS.opacity));
  o.splitVistas = DEFAULT_OPTIONS.splitVistas.map((d, i) => (Array.isArray(o.splitVistas) && VISTAS.includes(o.splitVistas[i]) ? o.splitVistas[i] : d));
  o.palettes = Array.isArray(o.palettes) || !o.palettes ? {} : { ...o.palettes };
  return o;
}

export function loadOptions(): Opciones {
  try {
    const v = localStorage.getItem(KEY);
    if (v) return limpiar(JSON.parse(v));
    // Primera vez con este mapa: se arranca viendo nubes, lluvia y tormentas aunque antes estuvieran apagadas.
    return { ...limpiar(JSON.parse(localStorage.getItem(VIEJA) ?? '{}')), lluvia: true, producto: 'lluvia', satelite: true, tormentasSat: true, nowcast: true };
  } catch {
    return { ...DEFAULT_OPTIONS };
  }
}

export function saveOptions(o: Opciones) {
  localStorage.setItem(KEY, JSON.stringify(o));
}
