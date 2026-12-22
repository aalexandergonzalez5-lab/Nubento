/**
 * Para observadores de tormentas: cuál conviene mirar y desde dónde. Sin red: se prueba solo.
 * Se elige un lugar para verla de lejos, nunca un punto de encuentro con la tormenta: fuera de su camino (con margen por
 * si se desvía o se apura), lejos de las otras tormentas, de los rayos y de los avisos graves. Si no hay ninguno que
 * cumpla, o falta un dato para saberlo, no se recomienda ir a ningún lado.
 */
import type { Respuesta } from '../shared/nubi.ts';
import type { WarningFeature } from '../shared/warnings.ts';
import type { SatSignal, SatStorm } from '../shared/tormentas-sat.ts';
import { KT_MS, LEVEL_TEXT, SUPERCELL_SHEAR_MS, consensusDay, dayLevel, type ModelsPointResponse } from '../shared/modelos.ts';
import { activeAt, notExpired, warningsAtPoint } from '../src/warnings/logic.ts';
import { bearing, coresIn, distKm, distToHull, hailSize, rumbo, type NearCore } from './push/reglas.ts';
import { VEL_MAX, type CeldaRayos } from './celdas-rayos.ts';

export interface Pueblo {
  nombre: string;
  provincia: string;
  lon: number;
  lat: number;
  /** Ciudad grande o cabecera: suele tener dónde refugiarse. */
  cabecera: boolean;
}
export interface DatosCaza {
  now: number;
  p: { lon: number; lat: number };
  /** Hora de la imagen (ms) y las tormentas; null: no hay imagen reciente. */
  sat: { hora: number; lista: SatStorm[] } | null;
  /** Rayos de los últimos 30 min; null: no están completos. */
  rayos: { lon: number; lat: number }[] | null;
  /** Celdas armadas con esos rayos, a la hora `hora` (ms). */
  celdas: { hora: number; lista: CeldaRayos[] };
  /** Núcleos del radar cerca de las candidatas, si hay. */
  nucleos?: NearCore[];
  avisos: WarningFeature[] | null;
  modelos: ((lon: number, lat: number) => ModelsPointResponse) | null;
  /** Localidades a `km` o menos de un punto. */
  pueblos: (lon: number, lat: number, km: number) => Pueblo[];
  /** Hay luz de día en el punto a esa hora. */
  dia: (lon: number, lat: number, t: number) => boolean;
}

// Criterios de Nubento. La distancia es al borde de la nube fría, que es más grande que la zona de lluvia y granizo.
/** Lo más cerca que se recomienda quedar, y cuánto se suma por cada hora de proyección. */
export const LEJOS_KM = 25;
const MAS_POR_HORA = 10;
/** Más lejos que esto ya no se la ve bien. */
const VER_KM = 80;
/** Hasta dónde se busca una tormenta y hasta dónde conviene moverse (después, la proyección ya no sirve). */
const BUSCAR_KM = 300, MOVERSE_KM = 60;
/** Cuánto tiempo tiene que seguir siendo un buen lugar una vez que llegaste. */
const QUEDARSE_MIN = 45;
const DESVIO = [-30, 0, 30], APURO = [0.7, 1, 1.4];
const MIN = 60_000;
const n0 = (x: number) => Math.round(x).toLocaleString('es-AR');
const may = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
type P = { lon: number; lat: number };

/** Algo para mirar (y de lo que hay que quedar lejos): una nube del satélite o una celda de rayos. */
export type Blanco = Pick<SatStorm, 'lon' | 'lat' | 'cx' | 'cy' | 'hull' | 'motion' | 'perMin' | 'signals' | 'cool' | 'place'> & {
  /** ms: de cuándo es la posición. */
  hora: number;
  /** Es una parte de un sistema grande. */
  adentro: boolean;
  nube: SatStorm | null;
};
const COS = (lat: number) => Math.cos((lat * Math.PI) / 180);
function deCelda(d: DatosCaza, c: CeldaRayos, nube: SatStorm | null): Blanco {
  const hull = [0, 1, 2, 3, 4, 5, 6, 7].map((i): [number, number] => [c.lon + (c.r * Math.cos((i * Math.PI) / 4)) / (111.32 * COS(c.lat)), c.lat + (c.r * Math.sin((i * Math.PI) / 4)) / 110.57]);
  const pueblo = d.pueblos(c.lon, c.lat, 40).filter((l) => l.cabecera).sort((a, b) => distKm(a.lon, a.lat, c.lon, c.lat) - distKm(b.lon, b.lat, c.lon, c.lat))[0];
  return {
    lon: c.lon, lat: c.lat, cx: c.lon, cy: c.lat, hull, motion: c.motion, perMin: c.perMin, cool: null, place: pueblo ? `cerca de ${pueblo.nombre}, ${pueblo.provincia}` : null,
    // Las señales del tope son de toda la nube: solo se le cuentan a la celda que está debajo del punto más frío.
    signals: nube && distKm(nube.lon, nube.lat, c.lon, c.lat) <= 40 ? nube.signals : [], hora: d.celdas.hora, adentro: !!nube, nube,
  };
}
/** Las nubes con rayos, con las grandes abiertas en sus celdas; y las celdas que todavía no tienen nube fría. */
export function blancos(d: DatosCaza): Blanco[] {
  const ns = (d.sat?.lista ?? []).filter((s) => s.flashes10), de = new Map<SatStorm | null, CeldaRayos[]>();
  for (const c of d.celdas.lista) {
    const [n] = ns.map((s) => ({ s, km: distToHull(c.lon, c.lat, s.hull, s.cx, s.cy) })).filter((x) => x.km <= 15).sort((a, b) => a.km - b.km);
    de.set(n?.s ?? null, [...(de.get(n?.s ?? null) ?? []), c]);
  }
  const out = (de.get(null) ?? []).map((c) => deCelda(d, c, null));
  for (const s of ns) {
    const cs = de.get(s) ?? [];
    if (s.big && cs.length) out.push(...cs.map((c) => deCelda(d, c, s)));
    else out.push({ lon: s.lon, lat: s.lat, cx: s.cx, cy: s.cy, hull: s.hull, perMin: s.perMin, signals: s.signals, cool: s.cool, place: s.place, 
      // El rumbo por rayos es más firme: el centro de la nube salta cuando cambia de forma.
      motion: [...cs].sort((a, b) => b.perMin - a.perMin)[0]?.motion ?? (s.motion && s.motion.kmh <= VEL_MAX ? s.motion : null), hora: d.sat!.hora, adentro: s.big, nube: s });
  }
  return out;
}

/** Distancia de un punto a la nube, `min` minutos después de la imagen: la menor entre lo previsto y sus desvíos. */
export function distanciaA(s: Pick<Blanco, 'hull' | 'cx' | 'cy' | 'motion'>, p: P, min: number): number {
  if (!s.motion) return distToHull(p.lon, p.lat, s.hull, s.cx, s.cy);
  let d = Infinity;
  for (const g of DESVIO)
    for (const a of APURO) {
      const km = (s.motion.kmh * a * min) / 60, r = ((s.motion.heading + g) * Math.PI) / 180;
      // Mover la nube hacia adelante es lo mismo que mover el punto hacia atrás.
      const lat = p.lat - (km * Math.cos(r)) / 110.57, lon = p.lon - (km * Math.sin(r)) / (111.32 * Math.cos((p.lat * Math.PI) / 180));
      d = Math.min(d, distToHull(lon, lat, s.hull, s.cx, s.cy));
    }
  return d;
}
/** Una hora aproximada de viaje: los km derechos, más un 30 % de vueltas, a 70 km/h. */
const viajeMin = (km: number) => (km * 1.3 * 60) / 70;

/** ¿Se puede estar ahí de `desde` a `hasta` (minutos desde ahora), lejos de todo? `margen`: km que tiene que haber. */
function lejosDeTodo(d: DatosCaza, p: P, desde: number, hasta: number, margen: number): boolean {
  if (d.rayos!.some((r) => Math.abs(r.lat - p.lat) < 0.5 && distKm(r.lon, r.lat, p.lon, p.lat) < margen)) return false;
  // De los sistemas grandes cuentan sus celdas y también toda la nube.
  const grandes = d.sat!.lista.filter((s) => s.big && s.flashes10).map((s) => ({ ...s, hora: d.sat!.hora }));
  for (const s of [...blancos(d), ...grandes]) {
    const lleva = Math.max(0, (d.now - s.hora) / MIN);
    if (distKm(s.cx, s.cy, p.lon, p.lat) > 700) continue;
    for (let m = desde; m <= hasta + 0.1; m += Math.max(5, (hasta - desde) / 8)) {
      // De la que no se sabe para dónde va, se cuenta que puede ir para cualquier lado, a 50 km/h.
      const sinRumbo = s.motion ? 0 : ((lleva + m) * 50) / 60;
      if (distanciaA(s, p, lleva + m) < margen + sinRumbo + (MAS_POR_HORA * (lleva + m)) / 60) return false;
    }
  }
  return true;
}
/** Un ACP, o una alerta naranja o roja, vigente en algún momento del rato que se estaría ahí. */
const conAviso = (d: DatosCaza, p: P, hasta: number) =>
  warningsAtPoint(d.avisos!, p.lon, p.lat).some((f) => (f.properties.kind === 'acp' || f.properties.level === 'rojo' || f.properties.level === 'naranja') && [0, hasta / 2, hasta].some((m) => activeAt(f, d.now + m * MIN)));

export interface Elegida {
  s: Blanco;
  puntos: number;
  /** Km de la persona a la nube. */
  km: number;
  porque: string[];
}
const SENAL: Record<SatSignal, string> = { ot: 'topes que sobresalen (corriente ascendente fuerte)', uv: 'forma de U o V en el tope', salto: 'los rayos aumentaron de golpe' };

/** De la más interesante para observar a la menos (criterio de Nubento). */
export function ordenar(d: DatosCaza): Elegida[] {
  const hoy = new Date(d.now - 3 * 3600_000).toISOString().slice(0, 10);
  const out: Elegida[] = [];
  for (const s of blancos(d)) {
    const km = distToHull(d.p.lon, d.p.lat, s.hull, s.cx, s.cy);
    if (km > BUSCAR_KM) continue;
    const porque = s.signals.map((x) => SENAL[x]);
    let n = s.signals.length * 3 + Math.min(2, s.perMin / 15);
    if (s.cool && !s.cool.merged && s.cool.dC <= -4) {
      n += 1;
      porque.push('sigue creciendo');
    }
    const c = d.modelos ? consensusDay(d.modelos(s.lon, s.lat).models.flatMap((m) => m.days.filter((x) => x.date === hoy))) : null;
    if ((c?.cape ?? 0) >= 1000 && (c?.shear ?? 0) >= SUPERCELL_SHEAR_MS) {
      n += 2;
      porque.push(`el pronóstico de la zona da ambiente para superceldas (CAPE ${n0(c!.cape!)} J/kg y cortante de ${n0(c!.shear! / KT_MS)} nudos)`);
    }
    const ns = s.nube || d.nucleos ? coresIn({ s: s as unknown as SatStorm, km: 0, eta: null, from: 0 }, d.nucleos, d.now).map((x) => x.core) : [];
    const mesh = Math.max(0, ...ns.filter((x) => (x.hail?.poh ?? 0) >= 0.4).map((x) => x.hail!.mesh)), dbz = Math.max(0, ...ns.map((x) => x.maxDbz ?? x.dbz));
    if (mesh >= 5) {
      n += 2;
      porque.push(`por radar puede tener granizo ${hailSize(mesh)}`);
    } else if (dbz >= 50) {
      n += 1;
      porque.push(`núcleo fuerte en el radar (${n0(dbz)} dBZ)`);
    }
    // Un sistema grande suele estar tapado por la lluvia, y a una muy rápida no hay cómo seguirla.
    if (s.adentro) n -= 2;
    if (s.motion && s.motion.kmh > 60) n -= 1;
    if (!s.motion) n -= 1;
    out.push({ s, puntos: n - km / 100, km, porque });
  }
  return out.sort((a, b) => b.puntos - a.puntos);
}

export type Mirador = { tipo: 'aca'; km: number } | { tipo: 'ir'; l: Pueblo; km: number; aNube: number; min: number } | { tipo: 'no'; porque: string };
export function mirador(d: DatosCaza, e: Elegida): Mirador {
  const no = (porque: string): Mirador => ({ tipo: 'no', porque });
  if (!d.rayos || !d.avisos) return no(`Ahora me faltan ${d.rayos ? 'los avisos oficiales' : 'los rayos'}, así que no te recomiendo ningún lugar.`);
  if (!lejosDeTodo(d, d.p, 0, 0, 16)) return no('Donde estás ya hay una tormenta encima o muy cerca: no salgas a buscarla. Quedate bajo techo.');
  if (conAviso(d, d.p, 0)) return no('Donde estás hay un aviso oficial grave (naranja, rojo o a corto plazo): no salgas a buscarla.');
  if (e.s.adentro) return no('Está metida en un sistema grande: la lluvia la tapa y hay otras celdas alrededor. No es para ir; mirala por el radar.');
  if (!e.s.motion) return no('Todavía no se sabe para dónde va, así que no te puedo decir desde dónde mirarla.');
  if (!d.dia(d.p.lon, d.p.lat, d.now + 60 * MIN)) return no('De noche no salgas a buscarla: no se ve venir el granizo ni el viento. Seguila por el radar.');
  if (e.km <= VER_KM && lejosDeTodo(d, d.p, 0, QUEDARSE_MIN, LEJOS_KM) && !conAviso(d, d.p, QUEDARSE_MIN)) return { tipo: 'aca', km: e.km };
  if (e.km > VER_KM + MOVERSE_KM) return no('Te queda lejos: cuando llegues ya va a haber cambiado. Mirala por el radar.');
  const lleva = Math.max(0, (d.now - e.s.hora) / MIN);
  const xs = d.pueblos(d.p.lon, d.p.lat, MOVERSE_KM)
    .map((l) => {
      const km = distKm(d.p.lon, d.p.lat, l.lon, l.lat), min = viajeMin(km);
      const aNube = distanciaA(e.s, l, lleva + min);
      // Lo mejor: cerca de donde estás, en una ciudad, y sin buscar el borde del margen.
      return { l, km, min, aNube, costo: km + (l.cabecera ? 0 : 25) + Math.abs(aNube - 45) / 2 };
    })
    .filter((x) => x.km > 3 && x.aNube <= VER_KM)
    .sort((a, b) => a.costo - b.costo);
  for (const x of xs) {
    if (!lejosDeTodo(d, x.l, 0, x.min + QUEDARSE_MIN, LEJOS_KM) || conAviso(d, x.l, x.min + QUEDARSE_MIN)) continue;
    // El viaje, derecho: que no pase cerca de ninguna.
    const pasos = [1, 2, 3, 4, 5].every((i) => {
      const q = { lon: d.p.lon + ((x.l.lon - d.p.lon) * i) / 5, lat: d.p.lat + ((x.l.lat - d.p.lat) * i) / 5 }, m = (x.min * i) / 5;
      return lejosDeTodo(d, q, m, m, LEJOS_KM) && !warningsAtPoint(d.avisos!, q.lon, q.lat).some((f) => f.properties.kind === 'acp' && activeAt(f, d.now + m * MIN));
    });
    if (pasos) return { tipo: 'ir', l: x.l, km: x.km, aNube: x.aNube, min: x.min };
  }
  return no('No encuentro cerca un lugar que quede lejos de los rayos, de los avisos y de su camino. Esta mirala por el radar.');
}

const CUIDADO = 'No te acerques más que eso: el granizo, las ráfagas y los rayos llegan lejos de la lluvia. Si escuchás truenos, metete en el auto o en un edificio.';
const cinco = (x: number) => Math.round(x / 5) * 5;

export function cazarAhora(d: DatosCaza): Respuesta {
  if (!d.sat) return { titulo: 'No tengo una imagen de satélite reciente', texto: 'Sin eso no te puedo decir cuál conviene. Probá en unos minutos.', fuente: '' };
  const hace = Math.max(0, Math.round((d.now - d.sat.hora) / MIN));
  const fuente = `Nubes y rayos: satélite GOES-19, hace ${hace} min. Hacia dónde van y las distancias son estimadas. El orden y el lugar son criterio de Nubento: no sé de rutas ni caminos cortados.`;
  const xs = ordenar(d);
  if (!xs.length) {
    const hay = blancos(d).length > 0;
    return { titulo: `No hay tormentas a menos de ${BUSCAR_KM} km`, texto: hay ? 'Hay otras más lejos: miralas en el mapa.' : 'Tampoco veo otras más lejos.', fuente, ir: hay ? 'tormentas' : undefined };
  }
  const donde = (e: Elegida) => {
    const r = rumbo(bearing(d.p.lon, d.p.lat, e.s.lon, e.s.lat));
    return `${e.s.place ? `${e.s.place}, ` : ''}${e.km < 5 ? 'encima tuyo' : `a ${n0(e.km)} km al ${r}`}`;
  };
  const va = (s: Blanco) => (s.motion ? (s.motion.kmh >= 10 ? `va hacia el ${rumbo(s.motion.heading)} a unos ${n0(cinco(s.motion.kmh))} km/h` : 'casi no se mueve') : 'todavía no se sabe para dónde va');
  const [e] = xs, m = mirador(d, e);
  // Si a la primera no hay cómo mirarla bien pero a otra sí, se dice.
  const otra = m.tipo === 'no' ? xs.slice(1, 4).map((x) => ({ x, m: mirador(d, x) })).find((y) => y.m.tipo !== 'no') : undefined;
  const lugar = (q: Mirador, x: Elegida) =>
    q.tipo === 'aca' ? `Quedate donde estás: la tenés a ${n0(q.km)} km y no viene hacia vos. Mirá hacia el ${rumbo(bearing(d.p.lon, d.p.lat, x.s.lon, x.s.lat))}.`
    : q.tipo === 'ir' ? `Andá a ${q.l.nombre}, ${q.l.provincia} (a ${n0(q.km)} km al ${rumbo(bearing(d.p.lon, d.p.lat, q.l.lon, q.l.lat))}). Quedarías a unos ${n0(cinco(q.aNube))} km de la nube y fuera de su camino. Mirá hacia el ${rumbo(bearing(q.l.lon, q.l.lat, x.s.lon, x.s.lat))}.`
    : q.porque;
  const algo = e.puntos > 0 && e.porque.length > 0;
  return {
    titulo: `${algo ? 'La más interesante' : 'Ninguna muestra señales fuertes; la mejor'}: ${donde(e)}`,
    puntos: [
      `Por qué: ${[...e.porque, `${n0(e.s.perMin)} rayos por minuto`].join('; ')}${e.s.adentro ? '. Es parte de un sistema grande de tormentas' : ''}.`,
      `Movimiento: ${va(e.s)}.`,
      ...(m.tipo === 'no' ? [] : [`Dónde mirarla: ${lugar(m, e)}`]),
      ...(otra ? [`Otra que sí podés mirar: ${donde(otra.x)}. ${lugar(otra.m, otra.x)}`] : xs[1] ? [`La segunda: ${donde(xs[1])}, ${n0(xs[1].s.perMin)} rayos por minuto, ${va(xs[1].s)}.`] : []),
    ],
    texto: m.tipo === 'no' ? `${m.porque}${otra ? ` ${CUIDADO}` : ''}` : CUIDADO,
    fuente, ir: 'tormentas', en: { lon: e.s.lon, lat: e.s.lat },
  };
}

/** Para otro día: las zonas con más potencial según los modelos. Es para planear, no hay tormentas todavía. */
const A_MANO_KM = 350;
export function cazarDia(d: DatosCaza, fecha: string, cual: string, ciudades: P2[]): Respuesta {
  const fuente = 'Pronóstico: acuerdo entre ECMWF, GFS e ICON, mirado en las ciudades grandes de Argentina. Puede cambiar: volvé a mirar ese mismo día.';
  const xs = ciudades
    .map((l) => {
      const ds = d.modelos ? d.modelos(l.lon, l.lat).models.flatMap((m) => m.days.filter((x) => x.date === fecha)) : [];
      const L = dayLevel(ds);
      return { l, c: consensusDay(ds), L, km: distKm(d.p.lon, d.p.lat, l.lon, l.lat), hay: ds.length };
    });
  if (!xs.some((x) => x.hay)) return { titulo: 'No tengo pronóstico para ese día', texto: 'Los modelos no llegan o todavía no cargaron.', fuente: '' };
  const buenas = xs.filter((x) => x.L.level >= 1).sort((a, b) => b.L.level - a.L.level || (b.c.cape ?? 0) * (b.c.shear ?? 1) - (a.c.cape ?? 0) * (a.c.shear ?? 1));
  // Ciudades pegadas cuentan como una sola zona.
  const zonas: typeof buenas = [];
  const lejos = (x: (typeof buenas)[0]) => zonas.every((z) => distKm(z.l.lon, z.l.lat, x.l.lon, x.l.lat) > 150);
  for (const x of buenas.filter((b) => b.km <= A_MANO_KM)) if (zonas.length < 2 && lejos(x)) zonas.push(x);
  const cerca = zonas.length;
  for (const x of buenas) if (zonas.length < 3 && lejos(x)) zonas.push(x);
  if (!zonas.length) return { titulo: `${may(cual)} no veo zonas con tormentas`, texto: 'En ninguna ciudad grande los modelos muestran ambiente para tormentas.', fuente };
  const oficial = (p: P) => !!d.avisos && warningsAtPoint(d.avisos, p.lon, p.lat).some((f) => f.properties.kind !== 'acp' && notExpired(f, d.now) && activeAt(f, Date.parse(`${fecha}T18:00:00-03:00`)) && /tormenta/i.test(f.properties.event));
  return {
    titulo: cerca ? `${may(cual)}, lo mejor a menos de ${A_MANO_KM} km: ${zonas[0].l.nombre}` : `${may(cual)} no hay nada cerca; la zona con más potencial es ${zonas[0].l.nombre}`,
    texto: 'Es para planear. Antes de salir preguntame «¿qué tormenta cazo?» y te digo cuál mirar y desde dónde.',
    puntos: zonas.map((z) => `${z.l.nombre} (a ${n0(z.km)} km): ${LEVEL_TEXT[z.L.level].toLowerCase()}, ${z.L.wet} de ${z.L.of} modelos${z.c.cape !== null ? `. CAPE ${n0(z.c.cape)} J/kg` : ''}${z.c.shear !== null ? `, cortante ${n0(z.c.shear / KT_MS)} nudos` : ''}${z.c.peakHour !== null ? `, lo más inestable cerca de las ${z.c.peakHour} h` : ''}.${oficial(z.l) ? ' Hay una alerta oficial para ese día.' : ''}`),
    fuente,
  };
}
type P2 = P & { nombre: string };
