/**
 * Para dónde se corrieron las nubes entre dos imágenes del satélite: con eso la animación las desplaza de una a la otra en vez
 * de cambiarlas de golpe. Es solo para que se vea fluido: las imágenes medidas son una cada 10 minutos y lo de en medio está
 * calculado. No se usa para avisos ni para el rumbo de las tormentas (eso es server/rumbo.ts).
 */
import { SAT_REGION } from './satelite.ts';

/** Una flecha cada 0,2° (~20 km): dos bytes con signo, este y norte. */
export const MOV_PASO = 0.2;
export const MOV_W = Math.round((SAT_REGION.e - SAT_REGION.w) / MOV_PASO);
export const MOV_H = Math.round((SAT_REGION.n - SAT_REGION.s) / MOV_PASO);
/** Grados por unidad (~0,7 km): alcanza para 0,8° entre una imagen y la otra. */
export const MOV_U = 0.00625;
/** Con más tiempo que este entre las dos, no se puede saber: se funden. */
export const MOV_MAX_MS = 65 * 60_000;
