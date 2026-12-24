/**
 * Qué nube es, por lo que mide el satélite: altura del tope y espesor óptico (cuánta luz tapa). Son los nueve tipos del
 * ISCCP (Rossow y Schiffer 1999: niveles en 680 y 440 hPa, espesores 3,6 y 23), con sus nombres de siempre. Los rayos dicen
 * cuándo una nube alta es de tormenta. El satélite ve desde arriba: lo que está tapado por otra nube no se ve, ni un cúmulo
 * más chico que su cuadrito (docs/tormentas-3d.md).
 */
export type NubeId = 'ci' | 'cs' | 'yu' | 'cb' | 'ac' | 'as' | 'ns' | 'cu' | 'sc' | 'st';
/** Nombre, cómo es, y espesor aproximado (km) para dibujarla. */
export const NUBE: Record<NubeId, { nombre: string; como: string; grosor: number }> = {
  ci: { nombre: 'Cirrus', como: 'Alta y finita, de hielo. El sol pasa casi entero.', grosor: 0.7 },
  cs: { nombre: 'Cirrostratus', como: 'Velo alto de hielo. Puede hacer un halo en el Sol o la Luna.', grosor: 1.6 },
  yu: { nombre: 'Yunque de tormenta', como: 'La parte de arriba de una tormenta, que el viento estira.', grosor: 2.4 },
  cb: { nombre: 'Cumulonimbus', como: 'Nube de tormenta: de cerca del suelo hasta lo más alto, con rayos.', grosor: 12 },
  ac: { nombre: 'Altocúmulus', como: 'De altura media, en copos o borreguitos.', grosor: 0.7 },
  as: { nombre: 'Altostratus', como: 'Capa gris de altura media. El sol se ve como detrás de un vidrio.', grosor: 1.8 },
  ns: { nombre: 'Nimbostratus', como: 'Capa gruesa y oscura, la de la lluvia pareja.', grosor: 5 },
  cu: { nombre: 'Cúmulus', como: 'Baja y suelta, como de algodón.', grosor: 1.1 },
  sc: { nombre: 'Estratocúmulus', como: 'Baja, en rollos o parches grises.', grosor: 0.8 },
  st: { nombre: 'Estratus', como: 'Capa baja, pareja y gris. Pegada al suelo es niebla.', grosor: 0.7 },
};
const FINA = 3.6, GRUESA = 23;
/** 680 y 440 hPa en la atmósfera estándar (km). */
const BAJA_KM = 3.2, MEDIA_KM = 6.5;

/** `h`: tope (km). `tau`: espesor óptico. `rayos`: km al núcleo con rayos más cercano, en radios de ese núcleo (Infinity: ninguno). */
export function tipoNube(h: number, tau: number, rayos: number): NubeId {
  if (h >= MEDIA_KM) return rayos < 1 ? 'cb' : rayos < 4 && tau >= 1 ? 'yu' : tau < FINA ? 'ci' : tau < GRUESA ? 'cs' : 'ns';
  if (rayos < 0.6) return 'cb';
  if (h >= BAJA_KM) return tau < FINA ? 'ac' : tau < GRUESA ? 'as' : 'ns';
  return tau < FINA ? 'cu' : tau < GRUESA ? 'sc' : 'st';
}

/** Espesor óptico en un byte (0: sin nube). De noche el satélite no pasa de 16. */
export const tauCode = (t: number) => (t > 0 ? Math.max(1, Math.min(255, Math.round(Math.log1p(t) * 50))) : 0);
export const tauDe = (c: number) => Math.expm1(c / 50);
/** Altura en un byte: décimas de km (0: sin nube). */
export const altCode = (m: number) => (m > 0 ? Math.max(1, Math.min(255, Math.round(m / 100))) : 0);
