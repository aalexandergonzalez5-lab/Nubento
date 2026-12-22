/**
 * Paletas del satélite: temperatura del tope de las nubes (familia `ir`, canal 13) y vapor de agua (`wv`, canal 9), en °C.
 * Se escriben de lo más frío a lo más cálido, «valor color» (color #rrggbb o #rrggbbaa); `!` después del valor: color fijo
 * hasta el siguiente. Más frío que el primer valor toma el primer color.
 */
import { IR_NUBENTO } from '../../shared/satelite.ts';
import { hexRgb, toPal, viridis, rgbHex, type Family, type Palette, type RGBA, type Stop } from './paletas.ts';

const leer = (t: string): Stop[] =>
  t.trim().split(/\s+(?=-?\d+!?\s*#)/).map((x) => {
    const [, v, fijo, h] = /^(-?\d+(?:\.\d+)?)(!?)\s*#([0-9a-f]{6}(?:[0-9a-f]{2})?)$/i.exec(x)!;
    const c = [...hexRgb(h), h.length > 6 ? parseInt(h.slice(6), 16) : 255] as RGBA;
    return fijo ? { v: Number(v), c, solid: true } : { v: Number(v), c };
  });
const pal = (id: string, name: string, family: Family, stops: string | Stop[], source = 'Nubento'): Palette => {
  const p: Palette = { id, name, family, source, scale: 1, units: '°C', stops: typeof stops === 'string' ? leer(stops) : stops };
  p.text = toPal(p);
  return p;
};
/** Colores repartidos parejo entre dos temperaturas. */
const rampa = (cols: string[], frio: number, calido: number) => cols.map((h, i) => `${Math.round(frio + ((calido - frio) * i) / (cols.length - 1))} ${h}`).join(' ');
/** Lo que no es nube de tormenta, en grises que se van aclarando con la altura; el suelo, transparente. */
const GRIS = ' -31 #e8edf2ee -20 #c3cbd4b8 -8 #a3adb878 4 #8d98a438 14 #8d98a400';
/** Lo cálido, del último color de la rampa a transparente. */
const fin = (h: string, de = -15, a = 14) => ` ${de} ${h}c0 ${a} ${h}00`;
const VIRIDIS = Array.from({ length: 9 }, (_, i) => rgbHex(viridis(1 - i / 8)));
const CIVIDIS = ['#fee838', '#e1cc55', '#c3b369', '#a59c74', '#8a8678', '#707173', '#575d6d', '#3b496c', '#123570'];
const APTA = 'Apta para daltonismo';

export const SAT_PALETTES: Palette[] = [
  pal('nb-ir', 'Nubento', 'ir', IR_NUBENTO.map(([v, h, a]) => ({ v, c: [...hexRgb(h), a] as RGBA }))),
  pal('nb-ir-clasica', 'Clásica', 'ir', '-90 #f5d0fe -80 #a21caf -70 #dc2626 -60 #f97316 -50 #facc15 -40 #22c55e -32 #38bdf8' + GRIS),
  pal('nb-ir-arcoiris', 'Arcoíris', 'ir', rampa(['#7a0403', '#ca2a04', '#f66b19', '#faba39', '#c7ef34', '#72fe5e', '#1ae4b6', '#36aaf9', '#4662d7'], -88, -34) + GRIS),
  pal('nb-ir-severo', 'Solo lo severo', 'ir', '-90 #ffffff -82 #ff5cf4 -74 #d1007a -67 #f01414 -61 #ff9d00 -56 #fff04a -54 #f7f9fbf5 -40 #d9dee4e6 -25 #b4bcc6b0 -8 #98a2ae60 12 #8d98a400'),
  pal('nb-ir-fuego', 'Fuego', 'ir', rampa(['#fcffd0', '#f9d423', '#fb9b06', '#ed6925', '#cf4446', '#a52c60', '#781c6d', '#4a0c6b'], -88, -30) + ' -10 #2f1050b0 14 #1b0c4100'),
  pal('nb-ir-neon', 'Neón', 'ir', '-92 #ffffff -84 #ff2bd6 -74 #ff1f4b -66 #ff7a00 -58 #f7ff00 -50 #39ff14 -42 #00f0ff -34 #3a4dff -26 #2b2f77d0 -8 #2b2f7770 12 #2b2f7700'),
  pal('nb-ir-hielo', 'Hielo', 'ir', rampa(['#ffffff', '#d9f3ff', '#9fdcff', '#5bb8f5', '#2b8be0', '#1b5fb8', '#17408a'], -88, -25) + fin('#17305f', -12)),
  pal('nb-ir-atardecer', 'Atardecer', 'ir', rampa(['#f0f921', '#fdca26', '#fb9f3a', '#ed7953', '#d8576b', '#bd3786', '#9c179e', '#7301a8', '#47039f'], -88, -28) + fin('#33127a', -12)),
  pal('nb-ir-tropical', 'Tropical', 'ir', '-92 #fff7e0 -84 #7a1d00 -76 #d4380d -68 #ff8b3d -60 #ffd666 -52 #b7eb4f -44 #36cfa0 -36 #13a8a8 -31 #a8dcdc' + GRIS.replace('-31 #e8edf2ee', '-27 #dfe7ecdd')),
  pal('nb-ir-pastel', 'Pastel', 'ir', '-90 #ffffff -80 #d9a7e8 -70 #f29bab -62 #f7bd93 -54 #f7e6a0 -46 #b5e3b0 -38 #a3d5ee' + GRIS),
  pal('nb-ir-escalones', 'Cada 10 °C', 'ir', '-100! #ffffff -90! #f0abfc -80! #a21caf -70! #dc2626 -60! #f97316 -50! #facc15 -40! #22c55e -30! #7dd3fc -20! #cbd5e1c0 -10! #94a3b880 0! #94a3b840 10! #94a3b800'),
  // Los cortes de la curva «BD», la que se usa para estimar la fuerza de los ciclones (técnica de Dvorak, 1984).
  pal('nb-ir-bd', 'Dvorak (BD)', 'ir', '-110! #555555 -80! #878787 -75! #ffffff -69! #000000 -63! #a0a0a0 -53! #6e6e6e -41! #3c3c3c -30 #cacacaf0 9 #6d6d6d50 14 #6d6d6d00', 'Curva BD de la técnica de Dvorak'),
  pal('nb-ir-gris', 'Grises', 'ir', '-90 #ffffff -70 #f4f6f8 -50 #ccd2d9f8 -30 #98a1abe0 -10 #6b7580a0 14 #56606b00'),
  pal('nb-ir-negativo', 'Negativo', 'ir', '-90 #05070a -75 #10151c -60 #39424d -45 #6b7682 -30 #a3adb8f0 -10 #d5dbe180 14 #ffffff00'),
  pal('nb-ir-viridis', 'Viridis', 'ir', rampa(VIRIDIS, -88, -20) + fin('#440154', -8), APTA),
  pal('nb-ir-cividis', 'Azul y amarillo', 'ir', rampa(CIVIDIS, -88, -20) + fin('#00224e', -8), APTA),

  pal('nb-wv', 'Nubento', 'wv', '-85 #ffffff -78 #7c3aed -70 #1d4ed8 -62 #22a7e8 -54 #a5e8f7 -46 #f4f7f9 -39 #aeb5bd -32 #5d6169 -26 #6b3f1d -19 #c2590a -12 #f59e0b', 'Nubento'),
  pal('nb-wv-clasica', 'Clásica', 'wv', '-78 #a21caf -68 #2563eb -58 #7dd3fc -48 #f5f5f4 -38 #a8a29e -28 #57534e -20 #b45309 -10 #451a03'),
  pal('nb-wv-verde', 'Verde y marrón', 'wv', '-85 #ffffff -72 #003c30 -62 #01665e -54 #35978f -47 #9bd8cd -40 #f5f5f0 -33 #dfc27d -26 #bf812d -19 #8c510a -10 #543005'),
  pal('nb-wv-fuego', 'Aire seco', 'wv', '-80 #f8fafc -60 #cbd5e1 -45 #64748b -36 #1e293b -30 #7f1d1d -24 #dc2626 -18 #f59e0b -11 #fef08a'),
  pal('nb-wv-gris', 'Grises', 'wv', '-80 #ffffff -55 #d5d9de -40 #8b929b -25 #3a4048 -10 #0b0e12'),
  pal('nb-wv-cividis', 'Azul y amarillo', 'wv', rampa(CIVIDIS, -78, -14), APTA),
];
