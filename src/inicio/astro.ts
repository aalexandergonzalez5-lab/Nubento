/**
 * Sol, Luna, planetas y eclipses para un lugar y un momento. Las posiciones las calcula Astronomy Engine (Don Cross,
 * licencia MIT; error menor a 1 minuto de arco según su autor); acá se arma lo que se muestra. Todo pasa en el celu:
 * no se le pregunta a ningún servidor. Se descarga aparte, después de mostrar la pantalla.
 */
import {
  Body, Equator, HourAngle, Horizon, Illumination, MoonPhase, NextLocalSolarEclipse, NextLunarEclipse, NextMoonQuarter, Observer,
  SearchAltitude, SearchHourAngle, SearchLocalSolarEclipse, SearchLunarApsis, SearchLunarEclipse, SearchMoonPhase, SearchMoonQuarter, SearchRiseSet, Seasons, NextLunarApsis,
} from 'astronomy-engine';

const MIN = 60_000, HORA = 60 * MIN, DIA = 24 * HORA, AR = 3 * HORA;
const RAD = Math.PI / 180;

export interface Pos {
  alt: number;
  az: number;
}
export interface Astro {
  lat: number;
  lon: number;
  at: number;
  /** Medianoche (hora argentina) del día de `at`. */
  dia: number;
  sol: Pos & {
    sale: number | null;
    sePone: number | null;
    /** Cuando está más alto. */
    medio: { t: number; alt: number };
    /** Crepúsculos (sol a −6°, −12° y −18°): mañana y tarde. */
    civil: [number | null, number | null];
    nautico: [number | null, number | null];
    astro: [number | null, number | null];
    /** Luz dorada: sol a menos de 6° de altura, a la mañana (hasta) y a la tarde (desde). */
    dorada: [number | null, number | null];
    /** Horas de luz (ms) y cuánto cambió desde ayer. */
    luz: number | null;
    cambio: number | null;
    arco: (Pos & { t: number })[];
  };
  luna: Pos & {
    /** 0 nueva, 90 creciente, 180 llena, 270 menguante. */
    fase: number;
    nombre: string;
    /** Parte iluminada del disco (0–1). */
    ilum: number;
    /** Días desde la luna nueva. */
    edad: number;
    /** Próxima salida y puesta. */
    sale: number | null;
    sePone: number | null;
    km: number;
    /** Hacia dónde queda el borde iluminado, en grados desde arriba (sentido horario), como se ve desde el lugar. */
    limbo: number;
    /** Cuánto se ve girada la cara de la Luna respecto de las fotos con el norte arriba. */
    giro: number;
    arco: (Pos & { t: number })[];
    fases: { q: 0 | 1 | 2 | 3; t: number; super: boolean }[];
  };
  planetas: { nombre: string; alt: number; az: number; mag: number; desde: number | null; hasta: number | null; hacia: number; todaLaNoche: boolean }[];
  estrellas: (Pos & { m: number })[];
  eclipses: { que: 'sol' | 'luna'; tipo: string; t: number; tapa: number; desde: number; hasta: number }[];
  estacion: { nombre: string; t: number };
}

/** Las estrellas más brillantes: ascensión recta (h), declinación (°) J2000 y magnitud (redondeadas). */
const ESTRELLAS: [number, number, number][] = [
  [6.752, -16.72, -1.5], [6.399, -52.7, -0.7], [14.66, -60.83, -0.3], [14.261, 19.18, 0], [18.616, 38.78, 0], [5.278, 46, 0.1], [5.242, -8.2, 0.1],
  [7.655, 5.22, 0.3], [1.629, -57.24, 0.5], [5.919, 7.41, 0.5], [14.064, -60.37, 0.6], [19.846, 8.87, 0.8], [12.443, -63.1, 0.8], [4.599, 16.51, 0.9],
  [16.49, -26.43, 1], [13.42, -11.16, 1], [7.755, 28.03, 1.1], [22.961, -29.62, 1.2], [20.69, 45.28, 1.3], [12.795, -59.69, 1.3], [10.139, 11.97, 1.4],
  [6.977, -28.97, 1.5], [7.577, 31.89, 1.6], [17.56, -37.1, 1.6], [12.519, -57.11, 1.6], [5.419, 6.35, 1.6], [5.438, 28.61, 1.7], [5.604, -1.2, 1.7],
  [5.679, -1.94, 1.8], [22.137, -46.96, 1.7], [5.533, -0.3, 2.2], [5.796, -9.67, 2.1], [7.14, -26.39, 1.8], [18.403, -34.38, 1.8], [9.46, -8.66, 2],
  [2.12, 23.46, 2], [0.726, -17.99, 2], [6.378, -17.96, 2], [6.629, 16.4, 1.9], [11.818, 14.57, 2.1], [10.333, 19.84, 2], [21.736, 9.88, 2.4], [0.22, 15.18, 2.8],
  [23.079, 15.21, 2.5], [23.063, 28.08, 2.4], [3.038, 4.09, 2.5], [18.921, -26.3, 2], [17.582, 12.56, 2.1], [15.578, 26.71, 2.2], [0.14, 29.09, 2.1],
];
const PLANETAS: [Body, string][] = [[Body.Mercury, 'Mercurio'], [Body.Venus, 'Venus'], [Body.Mars, 'Marte'], [Body.Jupiter, 'Júpiter'], [Body.Saturn, 'Saturno']];

export function nombreFase(f: number): string {
  const x = ((f % 360) + 360) % 360;
  // Las cuatro fases principales duran un instante: se nombran hasta ~12 h antes y después.
  if (x < 6 || x > 354) return 'Luna nueva';
  if (Math.abs(x - 90) <= 6) return 'Cuarto creciente';
  if (Math.abs(x - 180) <= 6) return 'Luna llena';
  if (Math.abs(x - 270) <= 6) return 'Cuarto menguante';
  return x < 90 ? 'Luna creciente' : x < 180 ? 'Gibosa creciente' : x < 270 ? 'Gibosa menguante' : 'Luna menguante';
}

export function calcular(lat: number, lon: number, at: number): Astro {
  const obs = new Observer(lat, lon, 0);
  const D = (t: number) => new Date(t);
  const dia = Math.floor((at - AR) / DIA) * DIA + AR;
  const pos = (b: Body, t: number): Pos => {
    const e = Equator(b, D(t), obs, true, true);
    const h = Horizon(D(t), obs, e.ra, e.dec, 'normal');
    return { alt: h.altitude, az: h.azimuth };
  };
  const ms = (t: { date: Date } | null) => (t ? t.date.getTime() : null);
  const salida = (b: Body, dir: 1 | -1, desde: number, dias = 1) => ms(SearchRiseSet(b, obs, dir, D(desde), dias));
  const cruza = (dir: 1 | -1, alt: number) => ms(SearchAltitude(Body.Sun, obs, dir, D(dia), 1, alt));
  const arco = (b: Body, t0: number, t1: number) => {
    const out: (Pos & { t: number })[] = [];
    for (let i = 0; i <= 48; i++) {
      const t = t0 + ((t1 - t0) * i) / 48;
      out.push({ t, ...pos(b, t) });
    }
    return out;
  };

  // ---- Sol
  const sale = salida(Body.Sun, 1, dia), sePone = salida(Body.Sun, -1, dia);
  const luz = sale !== null && sePone !== null && sePone > sale ? sePone - sale : null;
  const s0 = salida(Body.Sun, 1, dia - DIA), p0 = salida(Body.Sun, -1, dia - DIA);
  const ayer = s0 !== null && p0 !== null && p0 > s0 ? p0 - s0 : null;
  const m = SearchHourAngle(Body.Sun, obs, 0, D(dia));
  const sol: Astro['sol'] = {
    ...pos(Body.Sun, at),
    sale, sePone, luz,
    cambio: luz !== null && ayer !== null ? luz - ayer : null,
    medio: { t: m.time.date.getTime(), alt: m.hor.altitude },
    civil: [cruza(1, -6), cruza(-1, -6)],
    nautico: [cruza(1, -12), cruza(-1, -12)],
    astro: [cruza(1, -18), cruza(-1, -18)],
    dorada: [cruza(1, 6), cruza(-1, 6)],
    arco: sale !== null && sePone !== null && sePone > sale ? arco(Body.Sun, sale, sePone) : [],
  };

  // ---- Luna
  const fase = MoonPhase(D(at));
  const il = Illumination(Body.Moon, D(at));
  const lp = pos(Body.Moon, at);
  const nueva = ms(SearchMoonPhase(0, D(at), -31));
  // El paso por el cielo que está haciendo ahora o, si no se la ve, el próximo.
  const ls = lp.alt > -0.8 ? salida(Body.Moon, 1, at, -1.2) : salida(Body.Moon, 1, at, 2);
  const lb = ls !== null ? salida(Body.Moon, -1, ls + MIN, 1.2) : null;
  // La orientación, como se la ve ahora o cuando esté más alta.
  const ver = lp.alt > 5 ? at : SearchHourAngle(Body.Moon, obs, 0, D(at)).time.date.getTime();
  const le = Equator(Body.Moon, D(ver), obs, true, true), se = Equator(Body.Sun, D(ver), obs, true, true);
  const H = HourAngle(Body.Moon, D(ver), obs) * 15 * RAD;
  const dL = le.dec * RAD, dS = se.dec * RAD, dA = (se.ra - le.ra) * 15 * RAD;
  const giro = Math.atan2(Math.sin(H), Math.tan(lat * RAD) * Math.cos(dL) - Math.sin(dL) * Math.cos(H)) / RAD;
  // Ángulo de posición del borde iluminado (Meeus, Astronomical Algorithms, cap. 48), desde el norte hacia el este.
  const chi = Math.atan2(Math.cos(dS) * Math.sin(dA), Math.sin(dS) * Math.cos(dL) - Math.cos(dS) * Math.sin(dL) * Math.cos(dA)) / RAD;
  const fases: Astro['luna']['fases'] = [];
  let apsis = SearchLunarApsis(D(at - 15 * DIA));
  const perigeos: number[] = [];
  for (let i = 0; i < 5; i++) {
    if (apsis.kind === 0) perigeos.push(apsis.time.date.getTime());
    apsis = NextLunarApsis(apsis);
  }
  for (let q = SearchMoonQuarter(D(at)), i = 0; i < 4; q = NextMoonQuarter(q), i++) {
    const t = q.time.date.getTime();
    // «Superluna»: llena a un día o menos del punto más cercano a la Tierra (no hay una definición oficial).
    fases.push({ q: q.quarter as 0 | 1 | 2 | 3, t, super: q.quarter === 2 && perigeos.some((p) => Math.abs(p - t) <= DIA) });
  }
  const luna: Astro['luna'] = {
    ...lp, fase, nombre: nombreFase(fase), ilum: il.phase_fraction, edad: nueva === null ? 0 : (at - nueva) / DIA,
    sale: salida(Body.Moon, 1, at, 2), sePone: salida(Body.Moon, -1, at, 2), km: il.geo_dist * 149_597_870.7,
    limbo: (giro - chi + 720) % 360, giro, arco: ls !== null && lb !== null ? arco(Body.Moon, ls, lb) : [], fases,
  };

  // ---- Esta noche: del anochecer al amanecer (la noche en curso, si ya empezó)
  const solEn = (dir: 1 | -1, desde: number) => ms(SearchAltitude(Body.Sun, obs, dir, D(desde), 1.2, -6));
  const cae = sol.alt < -6 ? (ms(SearchAltitude(Body.Sun, obs, -1, D(at), -1.2, -6)) ?? at) : (solEn(-1, at) ?? at);
  const fin = solEn(1, Math.max(cae + MIN, at)) ?? cae + 10 * HORA;
  const planetas = PLANETAS.flatMap(([b, nombre]) => {
    let desde: number | null = null, hasta: number | null = null, mejor: Pos | null = null;
    for (let t = Math.max(cae, at); t <= fin; t += 15 * MIN) {
      const p = pos(b, t);
      if (p.alt < 10) continue;
      desde ??= t;
      hasta = t;
      if (!mejor || p.alt > mejor.alt) mejor = p;
    }
    if (!mejor) return [];
    const inicio = Math.max(cae, at);
    return [{ nombre, ...pos(b, at), mag: Illumination(b, D(at)).mag, desde, hasta, hacia: mejor.az, todaLaNoche: desde! - inicio < 20 * MIN && fin - hasta! < 20 * MIN }];
  });
  const estrellas = ESTRELLAS.map(([ra, dec, mg]) => {
    const h = Horizon(D(at), obs, ra, dec, 'normal');
    return { alt: h.altitude, az: h.azimuth, m: mg };
  }).filter((e) => e.alt > 0);

  // ---- Próximos eclipses que se ven desde acá
  const eclipses: Astro['eclipses'] = [];
  let es = SearchLocalSolarEclipse(D(at - 4 * HORA), obs);
  for (let i = 0; i < 6; i++) {
    // Que se vea la parte más tapada, y que se note.
    if (es.peak.altitude > 0 && es.obscuration >= 0.1 && es.partial_end.time.date.getTime() > at) {
      eclipses.push({ que: 'sol', tipo: es.kind === 'total' ? 'total' : es.kind === 'annular' ? 'anular' : 'parcial', t: es.peak.time.date.getTime(), tapa: es.obscuration, desde: es.partial_begin.time.date.getTime(), hasta: es.partial_end.time.date.getTime() });
      break;
    }
    es = NextLocalSolarEclipse(es.peak.time, obs);
  }
  let el = SearchLunarEclipse(D(at - 4 * HORA));
  for (let i = 0; i < 12; i++) {
    const t = el.peak.date.getTime();
    if (el.kind !== 'penumbral' && el.obscuration >= 0.1 && t + el.sd_partial * MIN > at && pos(Body.Moon, t).alt > 0) {
      eclipses.push({ que: 'luna', tipo: el.kind === 'total' ? 'total' : 'parcial', t, tapa: el.obscuration, desde: t - el.sd_partial * MIN, hasta: t + el.sd_partial * MIN });
      break;
    }
    el = NextLunarEclipse(el.peak);
  }
  eclipses.sort((a, b) => a.t - b.t);

  // ---- Próximo cambio de estación (en el hemisferio sur)
  const y = new Date(at).getUTCFullYear();
  const est = [y, y + 1].flatMap((a) => {
    const s = Seasons(a);
    return [[s.mar_equinox, 'el otoño'], [s.jun_solstice, 'el invierno'], [s.sep_equinox, 'la primavera'], [s.dec_solstice, 'el verano']] as const;
  }).map(([t, nombre]) => ({ nombre, t: t.date.getTime() })).find((x) => x.t > at)!;

  return { lat, lon, at, dia, sol, luna, planetas, estrellas, eclipses, estacion: est };
}
