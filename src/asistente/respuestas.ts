/**
 * Lo que contesta Nubi, con los datos que Nubento ya tiene. No es una IA: son reglas escritas acá, así que no inventa.
 * Los cortes de ropa y de colgar la ropa son criterio de Nubento. Sin DOM ni red: se prueba solo.
 */
import { llegadaTxt } from '../../shared/inicio.ts';
import { CLASE_TEXT, claseDe, SISTEMA_TEXT } from '../../shared/peligros.ts';
import { tipoCorto } from '../../shared/tipo-tormenta.ts';
import type { Respuesta } from '../../shared/nubi.ts';
import type { InicioResponse } from '../../shared/inicio.ts';
import type { WarningFeature } from '../../shared/warnings.ts';
import { porNucleo, type SatSignal, type SatStorm, type SatStormsResponse } from '../../shared/tormentas-sat.ts';
import { rumbo } from '../../shared/estaciones.ts';
import { CHANCE_TEXT, KT_MS, LEVEL_TEXT, nivelTexto, SHIP_FAVORABLE, SUPERCELL_SHEAR_MS, TORNADO_SHEAR01_MS, consensusDay, dayLevel, dayProbs, dayTemps, type ModelsPointResponse } from '../../shared/modelos.ts';
import { hora, n0, n1, veredicto, type Tono } from '../inicio/texto.ts';

export type PreguntaId = 'tormenta' | 'lluvia' | 'ropa' | 'ponerme' | 'severo' | 'potencial';
export const PREGUNTAS: { id: PreguntaId; texto: string; grupo: 'dia' | 'obs' }[] = [
  { id: 'tormenta', texto: '¿Viene una tormenta?', grupo: 'dia' },
  { id: 'lluvia', texto: '¿Va a llover?', grupo: 'dia' },
  { id: 'ropa', texto: '¿Cuelgo la ropa?', grupo: 'dia' },
  { id: 'ponerme', texto: '¿Qué me pongo?', grupo: 'dia' },
  { id: 'severo', texto: '¿Qué parámetros severos hay en mi zona?', grupo: 'obs' },
  { id: 'potencial', texto: '¿Qué tormenta tiene más potencial?', grupo: 'obs' },
];

export type { Respuesta };
export interface Entrada {
  now: number;
  p: { lon: number; lat: number };
  inicio: InicioResponse | null;
  avisos: WarningFeature[] | null;
  modelos: ModelsPointResponse | null;
  /** Solo para «potencial»: null mientras se pide. */
  tormentas: SatStormsResponse | null;
  /** Hay sol ahora. */
  dia: boolean;
}

const HORA = 3600_000;
const MODELOS = 'Pronóstico: acuerdo entre ECMWF, GFS e ICON.';
const ESPERA: Respuesta = { titulo: 'Todavía me faltan datos', texto: 'Los modelos o las estaciones no terminaron de cargar. Probá de nuevo en un minuto.', fuente: '' };
const diaDe = (t: number) => new Date(t - 3 * HORA).toISOString().slice(0, 10);
const delDia = (m: ModelsPointResponse | null, date: string) => m?.models.flatMap((x) => x.days.filter((d) => d.date === date)) ?? [];
const lloviendo = (cielo: string | null | undefined) => /lluvi|llovizn|chaparr|tormenta|precipit/i.test(cielo ?? '');

/** Algo que ya está o llega en las próximas 3 h, según satélite, rayos y la estación. */
export function encima({ inicio, now }: Entrada): string | null {
  if (!inicio) return null;
  if (inicio.rayos?.within) return 'Hay rayos cerca';
  if (lloviendo(inicio.estacion?.cielo)) return `En ${inicio.estacion!.nombre} informan ${inicio.estacion!.cielo!.toLowerCase()}`;
  const v = inicio.tormentas?.lista.filter((t) => t.eta !== null && t.eta <= 180).sort((a, b) => a.eta! - b.eta!)[0];
  if (v) return v.firme === false ? `Hay una ${CLASE_TEXT[v.clase].toLowerCase()} a ${Math.round(v.km)} km ${v.baja ? 'que se está debilitando' : 'que podría llegar'}` : `Viene una ${CLASE_TEXT[v.clase].toLowerCase()}: llegaría ${llegadaTxt(now, v.eta!, hora)}`;
  return inicio.tormentas?.lista.some((t) => t.km === 0) ? 'Tenés la nube de una tormenta encima' : null;
}

/** Lo que falta para saber si viene algo ahora: sin eso no se da a entender que está tranquilo. */
export function falta({ inicio }: Entrada): string | null {
  const f = [inicio?.tormentas ? '' : 'el satélite', inicio?.rayos?.complete ? '' : 'los rayos'].filter(Boolean);
  return f.length ? `Ojo: ahora me ${f.length > 1 ? 'faltan' : f[0] === 'los rayos' ? 'faltan' : 'falta'} ${f.join(' y ')}, así que no puedo asegurar que no venga algo.` : null;
}

function lluviaDia(e: Entrada, date: string, cual: string): string | null {
  const ds = delDia(e.modelos, date);
  if (!ds.length) return null;
  const pr = dayProbs(ds);
  const mm = pr.cd.precip ?? 0;
  const L = dayLevel(ds);
  return `${cual}: probabilidad de lluvia ${CHANCE_TEXT[pr.rain.c].toLowerCase()} (${pr.rain.n} de ${pr.rain.of} modelos)${mm >= 1 ? `, unos ${n0(mm)} mm en todo el día` : ''}${L.level ? `. ${nivelTexto(L)}` : ''}.`;
}

function lluvia(e: Entrada): Respuesta {
  const hoy = lluviaDia(e, diaDe(e.now), 'Hoy'), man = lluviaDia(e, diaDe(e.now + 24 * HORA), 'Mañana');
  const ya = encima(e);
  if (!hoy && !ya) return ESPERA;
  const c = hoy ? dayProbs(delDia(e.modelos, diaDe(e.now))).rain.c : 0;
  const titulo = ya ?? (c === 3 ? 'Sí, es muy posible hoy' : c === 2 ? 'Puede ser: los modelos no se ponen de acuerdo' : c === 1 ? 'Es poco probable hoy' : 'No parece que llueva hoy');
  return { titulo, puntos: [hoy, man, ya ? null : falta(e)].filter((x): x is string => !!x), fuente: `${ya ? 'Ahora: estación, satélite y rayos. ' : ''}${MODELOS}`, ir: 'lluvia' };
}

function ropa(e: Entrada): Respuesta {
  const hoy = delDia(e.modelos, diaDe(e.now));
  const ya = encima(e);
  if (!ya && (!hoy.length || !e.inicio)) return ESPERA;
  const est = e.inicio?.estacion ?? null;
  const pr = hoy.length ? dayProbs(hoy) : null;
  const puntos: string[] = [];
  if (pr) puntos.push(lluviaDia(e, diaDe(e.now), 'Hoy')!);
  if (est && est.hum !== null) puntos.push(`Humedad ${n0(est.hum)} %: ${est.hum >= 85 ? 'casi no va a secar' : est.hum >= 65 ? 'va a tardar' : 'seca bien'}.`);
  const raf = Math.max(est?.rafaga ?? 0, est?.viento ?? 0, (pr?.cd.gust ?? 0) * 3.6);
  if (raf >= 40) puntos.push(`Ráfagas de hasta ${n0(raf)} km/h: poné buenos broches.`);
  if (!e.dia) puntos.push('No hay sol ahora: tarda más.');
  const f = ya ? null : falta(e);
  if (f) puntos.push(f);
  const c = pr?.rain.c ?? 0;
  const titulo = ya ? 'No, mejor adentro' : c >= 2 ? 'Mejor no: puede llover' : est && est.hum !== null && est.hum >= 85 ? 'Podés, pero no va a secar' : c === 1 ? 'Dale, pero mirá el cielo cada tanto' : f ? 'En principio sí, pero me faltan datos' : 'Dale, colgala tranquilo';
  return { titulo, texto: ya ? `${ya}.` : undefined, puntos, fuente: `Humedad y viento medidos${est ? ` en ${est.nombre}` : ''}. ${MODELOS}` };
}

const ABRIGO: [number, string][] = [
  [30, 'Ropa bien liviana y clara, gorra y agua'],
  [24, 'Remera y ropa liviana'],
  [18, 'Remera, con un buzo a mano'],
  [12, 'Buzo o campera liviana'],
  [5, 'Campera abrigada'],
  [-99, 'Mucho abrigo: campera gruesa, gorro y guantes'],
];
export const abrigo = (t: number) => ABRIGO.find(([m]) => t >= m)![1];

function ponerme(e: Entrada): Respuesta {
  const est = e.inicio?.estacion;
  const ds = delDia(e.modelos, diaDe(e.now));
  const t = e.modelos ? dayTemps(e.modelos.models, diaDe(e.now)) : null;
  const ahora = est ? (est.st ?? est.temp) : null;
  if (ahora === null) return ESPERA;
  const puntos = [`Ahora ${est!.st !== null ? 'se sienten' : 'hay'} ${n0(ahora)}°.`];
  if (t && t.tmin !== null && t.tmax !== null) puntos.push(`Hoy: entre ${n0(t.tmin)}° y ${n0(t.tmax)}°${abrigo(t.tmax) !== abrigo(ahora) && t.tmax > ahora && e.dia ? '. A la tarde te va a sobrar abrigo' : ''}.`);
  const pr = ds.length ? dayProbs(ds) : null;
  const ya = encima(e);
  if (ya) puntos.push(`${ya}: si podés, esperá para salir.`);
  else if (pr && pr.rain.c >= 2) puntos.push((pr.cd.gust ?? 0) * 3.6 >= 45 ? 'Puede llover con viento: mejor piloto que paraguas.' : 'Llevá paraguas: puede llover.');
  return { titulo: abrigo(ahora), puntos, fuente: `Medido en ${est!.nombre}, a ${n0(est!.km)} km. Temperaturas del día: pronóstico del ECMWF.` };
}

function severo(e: Entrada): Respuesta {
  const fechas = [0, 1, 2].map((i) => diaDe(e.now + i * 24 * HORA));
  const dias = fechas.map((f) => delDia(e.modelos, f)).map((ds, i) => ({ ds, i })).filter((x) => x.ds.length);
  if (!dias.length) return ESPERA;
  const CUAL = ['hoy', 'mañana', 'pasado mañana'];
  // Se detalla hoy; si más adelante está peor, se avisa.
  const { ds, i } = dias[0];
  const c = consensusDay(ds), L = dayLevel(ds);
  const kt = (ms: number) => n0(ms / KT_MS);
  const p: string[] = [];
  if (c.cape !== null) p.push(`CAPE ${n0(c.cape)} J/kg: inestabilidad ${c.cape >= 4000 ? 'extrema' : c.cape >= 2500 ? 'fuerte' : c.cape >= 1000 ? 'moderada' : c.cape >= 100 ? 'baja' : 'casi nula'}${c.peakHour !== null && c.cape >= 100 ? `, con pico cerca de las ${c.peakHour} h` : ''}.`);
  if (c.shear !== null) p.push(`Cortante 0–6 km ${kt(c.shear)} nudos: ${c.shear >= SUPERCELL_SHEAR_MS ? 'alcanza para superceldas, si se forman tormentas' : 'no alcanza el valor típico de superceldas (35)'}.`);
  if (c.shear01 !== null) p.push(`Cortante 0–1 km ${kt(c.shear01)} nudos: ${c.shear01 >= TORNADO_SHEAR01_MS ? 'supera los 15 que favorecen rotación baja en superceldas' : 'por debajo de los 15 que favorecen rotación baja'}.`);
  if (c.ship !== null) p.push(`SHIP ${n1(c.ship)}: ${c.ship > SHIP_FAVORABLE ? 'favorable para granizo de 5 cm o más' : 'por debajo de 1, poco favorable para granizo muy grande'}.`);
  if (c.windex) p.push(`WINDEX ${n0(c.windex * KT_MS * 3.6)} km/h: es el techo que pone el aire, y casi ninguna tormenta lo alcanza.`);
  if (c.lr75 !== null) p.push(`Gradiente 700–500 hPa: ${n1(c.lr75)} °C/km.`);
  const peor = dias.slice(1).map((x) => ({ i: x.i, l: dayLevel(x.ds).level })).filter((x) => x.l > L.level).sort((a, b) => b.l - a.l)[0];
  return {
    titulo: `${nivelTexto(L)} ${CUAL[i]}`,
    texto: `${L.wet} de ${L.of} modelos dan lluvia con inestabilidad.${peor ? ` Ojo: ${CUAL[peor.i]} sube a «${LEVEL_TEXT[peor.l].toLowerCase()}».` : ''}`,
    puntos: p,
    fuente: 'Máximos del día según ECMWF, GFS e ICON (no todos dan cada dato, y no tienen por qué coincidir a la misma hora). Umbrales del SPC. Es pronóstico, no un sondeo medido.',
  };
}

const RAD = Math.PI / 180;
const km = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => 12742 * Math.asin(Math.sqrt(Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2));
const hacia = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) =>
  (Math.atan2(Math.sin((b.lon - a.lon) * RAD) * Math.cos(b.lat * RAD), Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((b.lon - a.lon) * RAD)) / RAD + 360) % 360;
const SENAL: Record<SatSignal, string> = { ot: 'topes que sobresalen', uv: 'forma de U o V fría', salto: 'salto de rayos' };
/** Orden (criterio de Nubento): primero más señales de severidad; a igual cantidad, más rayos por minuto. */
export const porPotencial = (xs: SatStorm[]) => porNucleo(xs).filter((s) => s.flashes10 > 0).sort((a, b) => b.signals.length - a.signals.length || b.perMin - a.perMin);

function potencial(e: Entrada): Respuesta {
  const r = e.tormentas;
  if (!r) return { titulo: 'Mirando el satélite…', fuente: '' };
  if (!r.time) return { titulo: 'No tengo una imagen de satélite reciente', texto: r.reason ?? 'Probá de nuevo en unos minutos.', fuente: '' };
  const ord = porPotencial(r.storms).slice(0, 3);
  const min = Math.round((e.now - Date.parse(r.time)) / 60_000);
  const fuente = `Observado por el GOES-19 hace ${min} min. Orden de Nubento: señales de tormenta severa y después rayos. El satélite ve la nube, no lo que pasa en el suelo.`;
  if (!ord.length) return { titulo: 'No hay tormentas con rayos ahora', fuente };
  const donde = (s: SatStorm) => `${s.place ? `${s.place}, ` : ''}a ${n0(km(e.p, s))} km al ${rumbo(hacia(e.p, s))}`;
  const dice = (s: SatStorm) => `${(s.big ? SISTEMA_TEXT : CLASE_TEXT)[claseDe(s, s.pel)]} (${donde(s)}): ${s.signals.length ? s.signals.map((x) => SENAL[x]).join(' y ') : 'sin señales de severidad'}, ${n0(s.perMin)} rayos por minuto${s.motion && s.motion.kmh >= 10 ? `, va hacia el ${rumbo(s.motion.heading)} a ${n0(s.motion.kmh)} km/h` : ''}.${s.tipo ? ` Tipo: ${tipoCorto(s.tipo)}.` : ''}`;
  return {
    titulo: ord[0].signals.length ? `La que más señales muestra: ${ord[0].place ?? `la del ${rumbo(hacia(e.p, ord[0]))}`}` : 'Hay tormentas, pero ninguna muestra señales de severidad',
    texto: 'Es para mirarla en el mapa, no para ir hacia ella: puede traer granizo, ráfagas y rayos lejos de la lluvia.',
    puntos: ord.map(dice), fuente, ir: 'tormentas', en: { lon: ord[0].lon, lat: ord[0].lat },
  };
}

export function responder(id: PreguntaId, e: Entrada): Respuesta {
  switch (id) {
    case 'tormenta': {
      const v = veredicto(e);
      return { titulo: v.titulo, texto: v.texto, puntos: [falta(e)].filter((x): x is string => !!x), fuente: 'Avisos del SMN, satélite y rayos de ahora; lo de más tarde es pronóstico.', ir: v.ir ?? undefined };
    }
    case 'lluvia': return lluvia(e);
    case 'ropa': return ropa(e);
    case 'ponerme': return ponerme(e);
    case 'severo': return severo(e);
    case 'potencial': return potencial(e);
  }
}

/** Lo escrito a mano que ya sabe contestar un botón: es más rápido y no gasta el cupo de la IA. */
export function reconocer(texto: string): PreguntaId | 'ruta' | null {
  const s = texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/\b(trafico|transito|cortes? de rutas?|rutas? cortadas?|estado de (la|las) rutas?)\b/.test(s)) return 'ruta';
  const q = s.replace(/ (hoy|ahora)$/, '');
  if (/^(cuelgo|tiendo|puedo colgar|puedo tender) la ropa$/.test(q)) return 'ropa';
  if (/^que (ropa )?me pongo$/.test(q)) return 'ponerme';
  if (/^(va a llover|llueve|llovera)$/.test(q)) return 'lluvia';
  if (/^(viene|vienen|hay) (una |alguna )?tormentas?$/.test(q)) return 'tormenta';
  if (/^que parametros severos (hay|estan favorecidos)( en mi zona)?$/.test(q)) return 'severo';
  return null;
}
export const RUTA: Respuesta = {
  titulo: 'Todavía no tengo datos de tránsito',
  texto: 'No sé de tráfico, cortes ni rutas inundadas, y no puedo decirte si un camino es seguro. Antes de salir, consultá a Vialidad y mirá los avisos y la lluvia de todo el recorrido.',
  fuente: 'Nubento no tiene una fuente oficial de rutas.',
};

export const animoDe = (tono: Tono | null, dia: boolean) => (tono === null || tono === 'info' ? 'pensar' : tono === 'rojo' || tono === 'naranja' ? 'alerta' : dia || tono === 'amarillo' ? 'hola' : 'noche');
