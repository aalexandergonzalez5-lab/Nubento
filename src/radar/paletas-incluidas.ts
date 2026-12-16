/**
 * Paletas .pal que vienen con Nubento (aportadas por el usuario del proyecto, 16/12/2026). Se respeta el
 * encabezado de cada archivo: autor o programa de origen va en `source`.
 * No se incluye "RadarScope1.pal": su encabezado dice "For WDT Use Only!". Quien la tenga la puede importar
 * en su navegador con "Importar paleta".
 */
import smn from './paletas/smn-scaledef.pal?raw';
import ncei from './paletas/ncei.pal?raw';
import gr2 from './paletas/gr2analyst.pal?raw';
import omega from './paletas/radaromega.pal?raw';
import spark from './paletas/sparkradar-concept1.pal?raw';
import base from './paletas/base-reflectivity.pal?raw';
import sambv from './paletas/sambv.pal?raw';
import zdr from './paletas/wdt-cu-zdr.pal?raw';
import { parsePal, type Palette } from './paletas.ts';

/** [id, nombre, origen, texto]: el orden es el del menú. */
export const INCLUDED_META: [string, string, string, string][] = [
  ['smn-scaledef', 'SMNscaledef', 'Generada con WxTools.org (Garrett Helms)', smn],
  ['ncei', 'NCEI', 'National Centers for Environmental Information (NOAA)', ncei],
  ['gr2analyst', 'GR2Analyst', 'Tabla de reflectividad por defecto de GRS', gr2],
  ['radaromega', 'RadarOmega', 'Archivo RadarOmega.pal', omega],
  ['sparkradar-concept1', 'SparkRadar concept 1', 'SparkRadar.app', spark],
  ['base-reflectivity', 'Base Reflectivity', 'Los Capital Ben', base],
  ['sambv', 'SamBV', 'Archivo SamBV.pal', sambv],
  ['wdt-cu-zdr', 'WDT CU ZDR', 'Archivo WDT_CU_ZDR.pal', zdr],
];

export const INCLUDED: Palette[] = INCLUDED_META.map(([id, name, source, text]) => parsePal(text, { id, name, source }));
