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
import stonyBrook from './paletas/stony-brook-zdr.pal?raw';
import nwsOmaha from './paletas/nws-omaha-zdr.pal?raw';
import casaWdssii from './paletas/casa-wdssii-zdr.pal?raw';
import samZdr from './paletas/samzdr.pal?raw';
import gr2Bv from './paletas/gr2analyst-bv.pal?raw';
import srLoops from './paletas/srradarloops-srv.pal?raw';
import experimentalBv from './paletas/experimental-bv.pal?raw';
import vortexVelo from './paletas/vortex-velo.pal?raw';
import vortexSrv from './paletas/vortex-srv-kts.pal?raw';
import correctMs from './paletas/correct-ms-bv.pal?raw';
import nwsVelo from './paletas/nws-velo.pal?raw';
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
  // Aportadas por el usuario del proyecto el 17/12/2026 (ZDR y velocidad).
  ['stony-brook-zdr', 'Stony Brook University (ZDR)', 'Archivo Stony_Brook_University.pal', stonyBrook],
  ['nws-omaha-zdr', 'NWS Omaha (ZDR)', 'Archivo NWS_Omaha.pal', nwsOmaha],
  ['casa-wdssii-zdr', 'CASA / WDSSII (ZDR)', 'Archivo CASA_WDSSII.pal', casaWdssii],
  ['samzdr', 'SamZDR', 'Archivo samZDR.pal', samZdr],
  ['gr2analyst-bv', 'GR2Analyst (velocidad)', 'Tabla de velocidad por defecto de GRS', gr2Bv],
  ['srradarloops-srv', 'srradarloops SRV', 'Archivo srradarloopssrv_bv.pal', srLoops],
  ['experimental-bv', 'Experimental SRM/Velocity', 'Archivo ExperimentalBV.pal', experimentalBv],
  ['vortex-velo', 'Vortex Velo', 'Archivo Vortex_Velo.pal', vortexVelo],
  ['vortex-srv-kts', 'Vortex SRV (kts)', 'Archivo Vortex_SRV_in_kts.pal', vortexSrv],
  ['correct-ms-bv', 'CorrectMSBV (m/s)', 'Archivo CorrectMSBV.pal', correctMs],
  ['nws-velo', 'NWS Velo (Almany Designs)', 'Almany Designs', nwsVelo],
];

export const INCLUDED: Palette[] = INCLUDED_META.map(([id, name, source, text]) => parsePal(text, { id, name, source }));
