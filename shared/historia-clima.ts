/** Lluvia y temperatura mes a mes desde 1950: lo que sale de /api/clima/historia y /api/clima/enso-mapa. */
export const ESTACIONES4 = ['verano', 'otono', 'invierno', 'primavera'] as const;
export type Estacion4 = (typeof ESTACIONES4)[number];
export const ESTACION4_TEXT: Record<Estacion4, string> = { verano: 'Verano', otono: 'Otoño', invierno: 'Invierno', primavera: 'Primavera' };
export interface HistoriaPunto {
  desde: number;
  /** Un valor por mes desde enero de `desde`: mm del mes y temperatura media (°C). */
  mm: (number | null)[];
  te: (number | null)[];
  /** Índice de El Niño: año, mes del medio del trimestre (0 a 11) y valor. */
  roni: [number, number, number][];
}
/** Lluvia de los años de Niño o de Niña contra todos (%); 0 si no coincidió en 6 de cada 10. `n`: cuántos años. */
export interface EnsoMapa { desde: number; x: { e: Estacion4; que: 'nino' | 'nina'; n: number; b: string }[] }
