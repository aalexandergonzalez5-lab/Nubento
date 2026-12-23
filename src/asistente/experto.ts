/**
 * Contesta lo que entendió `entender` con los datos de Nubento, para cualquier día del pronóstico y cualquier lugar.
 * Reglas propias, sin IA. Los cortes (helada, plan al aire libre) son criterio de Nubento.
 */
import type { Vivo } from '../../shared/inicio.ts';
import { TAMANO } from '../../shared/peligros.ts';
import type { Respuesta } from '../../shared/nubi.ts';
import { esActual, type EstacionRio } from '../../shared/rios.ts';
import { CHANCE_TEXT, chanceOf, KT_MS, LEVEL_TEXT, consensusDay, dayLevel, dayProbs, dayTemps, type ModelDay } from '../../shared/modelos.ts';
import { rumbo } from '../../shared/estaciones.ts';
import { activeAt, endMs, groupWarnings, notExpired, sentenceCase, warningsAtPoint, whenWord } from '../warnings/logic.ts';
import { cercanas, enAlerta } from '../rios/logic.ts';
import type { Astro } from '../inicio/astro.ts';
import { hora, n0, n1, veredicto } from '../inicio/texto.ts';
import { RUTA, abrigo, responder, type Entrada } from './respuestas.ts';
import { fechaLocal, type Entendido, type Tema } from './entender.ts';

export interface EntradaExperto extends Entrada {
  rios: EstacionRio[] | null;
  astro: Astro | null;
}
const DIA = 86_400_000;
const FUENTE = 'Pronóstico: acuerdo entre ECMWF, GFS e ICON (temperaturas: ECMWF). «Media» o «alta» dice cuántos modelos coinciden, no es un porcentaje.';
const FUENTE_PARTE = 'Pronóstico por parte del día: ECMWF y GFS. «Media» o «alta» dice cuántos modelos coinciden, no es un porcentaje.';
const NOMBRE: Record<Tema, string> = {
  ropa: 'Colgar la ropa', ponerme: 'Qué ponerte', lluvia: 'Lluvia', tormenta: 'Tormentas', granizo: 'Granizo', viento: 'Viento', temp: 'Temperatura', medido: 'Datos de ahora', rayos: 'Rayos', rio: 'Ríos',
  aviso: 'Alertas', severo: 'Parámetros severos', tornado: 'Tornados', potencial: 'Cazar tormentas', sol: 'Sol', luna: 'Luna', plan: 'Plan al aire libre', nieve: 'Nieve', tiempo: 'El tiempo', ruta: 'Rutas', saludo: 'Hola',
};
const PARTES = ['a la madrugada', 'a la mañana', 'a la tarde', 'a la noche'];
const mediodia = (f: string) => Date.parse(`${f}T12:00:00-03:00`);
export const nombreDia = (f: string, now: number) => {
  const d = Math.round((mediodia(f) - mediodia(fechaLocal(now))) / DIA);
  return d === 0 ? 'hoy' : d === 1 ? 'mañana' : new Date(mediodia(f)).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' }).replace(',', '');
};
const may = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const entendi = (x: Entendido, now: number) =>
  [
    x.temas.map((t) => NOMBRE[t]).join(' y '),
    x.ahora && !x.fechas.length ? 'ahora' : x.fechas.length > 2 ? `${nombreDia(x.fechas[0], now)} a ${nombreDia(x.fechas.at(-1)!, now)}` : x.fechas.map((f) => nombreDia(f, now)).join(' y '),
    typeof x.parte === 'number' ? PARTES[x.parte] : '',
    x.lugar?.nombre ?? 'tu lugar',
  ].filter(Boolean).join(' · ');

export interface Dia {
  f: string;
  ds: ModelDay[];
  t: { tmax: number | null; tmin: number | null };
}
const kmh = (ms: number | null) => (ms ?? 0) * 3.6;

const SEVEROS = new Set<Tema>(['granizo']);
/** Nubi no estima tornados: es fácil que se tome como un aviso. */
const SIN_TORNADO = { titulo: 'No pronostico tornados', texto: 'Nadie puede decir de antemano dónde va a haber uno. Guiate por los avisos del SMN, y si ves una nube que gira o baja hacia el suelo, metete en el cuarto más interno y bajo de una casa firme.' };
const lejano = (d: Dia) => d.ds.every((m) => m.shear === null);

/** Una línea por tema y día, y qué tan importante es (0 nada, 3 seguro). */
function linea(t: Tema, d: Dia, v: Vivo | null = null): { s: string; c: number } {
  const p = dayProbs(d.ds), L = dayLevel(d.ds);
  const ch = (c: 0 | 1 | 2 | 3) => CHANCE_TEXT[c].toLowerCase();
  const mm = p.cd.precip ?? 0;
  const lluvia = `probabilidad ${ch(p.rain.c)} de lluvia${mm >= 1 ? `, unos ${n0(mm)} mm` : ''}`;
  const temp = d.t.tmin !== null && d.t.tmax !== null ? `entre ${n0(d.t.tmin)}° y ${n0(d.t.tmax)}°` : 'temperatura sin datos';
  const raf = kmh(p.cd.gust);
  const viento = `ráfagas de hasta ${n0(raf)} km/h`;
  // Más allá de 3 días no se bajan los niveles de altura: sin eso no hay granizo ni superceldas que calcular.
  if (lejano(d) && SEVEROS.has(t)) return { s: 'Todavía es pronto para saberlo', c: 0 };
  switch (t) {
    case 'lluvia': return { s: may(lluvia), c: p.rain.c };
    case 'tormenta': return { s: `${LEVEL_TEXT[L.level]} (${L.wet} de ${L.of} modelos)`, c: L.level ? Math.max(1, p.storm.c) : 0 };
    case 'granizo': if (v && v.granizo.c > p.hail.c) return { s: `Probabilidad ${ch(v.granizo.c)} de granizo${v.granizo.tam > 1 ? ` ${TAMANO[v.granizo.tam].corto}` : ''}, por la tormenta que ${v.eta ? 'viene' : 'ya está'}`, c: v.granizo.c };
      return { s: `Probabilidad ${ch(p.hail.c)} de granizo grande${p.storm.c && !p.hail.c ? '. Con cualquier tormenta puede caer granizo chico' : ''}`, c: p.hail.c };
    case 'viento': return { s: `${may(viento)}${p.sgust.c ? `; en una tormenta, hasta ${n0((p.cd.windex ?? 0) * KT_MS * 3.6)} km/h` : ''}`, c: raf >= 60 || p.sgust.c >= 2 ? 3 : raf >= 40 ? 2 : 0 };
    case 'temp': return { s: `${may(temp)}${d.t.tmin !== null && d.t.tmin <= 3 ? '. Puede helar' : ''}`, c: 0 };
    case 'ponerme': return { s: d.t.tmax === null ? 'Sin datos de temperatura' : `${abrigo(d.t.tmax)} (${temp})${p.rain.c >= 2 ? '; llevá algo para la lluvia' : ''}`, c: 0 };
    case 'ropa': return { s: p.rain.c >= 2 ? 'Mejor no: puede llover' : p.rain.c === 1 ? 'Podés, pero mirá el cielo' : `Buen día para colgar${raf >= 40 ? ', con buenos broches' : ''}`, c: p.rain.c };
    case 'plan': {
      const mal = p.rain.c === 3 || (p.rain.c === 2 && mm >= 5) || L.level === 3 ? 'Mejor tené un plan bajo techo' : p.rain.c || L.level ? 'Se puede, con un plan B' : raf >= 60 ? 'Va a estar muy ventoso' : (d.t.tmax ?? 0) >= 34 ? 'Pinta bien, pero con mucho calor: sombra y agua' : 'Pinta bien';
      return { s: `${mal}: ${temp}, ${lluvia}, ${viento}`, c: p.rain.c };
    }
    default: return { s: `${may(temp)}, ${lluvia}, ${viento}${L.level ? `. ${LEVEL_TEXT[L.level]}` : ''}`, c: p.rain.c };
  }
}

/** Lluvia y temperatura de una parte del día, según los modelos que la dan (ECMWF y GFS). */
export function enParte(d: Dia, k: number) {
  const xs = d.ds.map((m) => m.partes?.[k]).filter((p): p is { mm: number; t: number } => !!p && p.mm !== null && p.t !== null);
  if (!xs.length) return null;
  const prom = (f: (x: { mm: number; t: number }) => number) => xs.reduce((a, x) => a + f(x), 0) / xs.length;
  // Llueve en esa parte si el modelo da medio milímetro o más (criterio de Nubento).
  return { c: chanceOf(xs.filter((x) => x.mm >= 0.5).length, xs.length), mm: prom((x) => x.mm), t: prom((x) => x.t), seco: xs.every((x) => x.mm < 0.2) };
}
type Parte = NonNullable<ReturnType<typeof enParte>>;
const llueve = (q: Parte) => `probabilidad ${CHANCE_TEXT[q.c].toLowerCase()} de lluvia${q.c && q.mm >= 1 ? `, unos ${n0(q.mm)} mm` : ''}`;
function lineaParte(t: Tema, q: Parte): string {
  const temp = `unos ${n0(q.t)}°`;
  switch (t) {
    case 'lluvia': case 'tormenta': return llueve(q);
    case 'temp': return temp;
    case 'ponerme': return `${abrigo(q.t).toLowerCase()} (${temp})${q.c >= 2 ? '; llevá algo para la lluvia' : ''}`;
    case 'ropa': return q.c >= 2 ? 'mejor no: puede llover' : q.c === 1 ? 'podés, pero mirá el cielo' : 'buen momento para colgar';
    case 'plan': return `${q.c === 3 ? 'mejor tené un plan bajo techo' : q.c ? 'se puede, con un plan B' : 'pinta bien'}: ${temp}, ${llueve(q)}`;
    default: return `${temp}, ${llueve(q)}`;
  }
}
const CON_PARTES = new Set<Tema>(['lluvia', 'tormenta', 'temp', 'ponerme', 'ropa', 'plan', 'tiempo']);

const POR_DIA = new Set<Tema>(['lluvia', 'tormenta', 'granizo', 'viento', 'temp', 'ponerme', 'ropa', 'plan', 'tiempo', 'severo']);

/** Vale en algún momento de ese día. */
const enDia = (f: Parameters<typeof notExpired>[0], d: string) => {
  const a = Date.parse(`${d}T00:00:00-03:00`), p = f.properties;
  return (!p.onset || Date.parse(p.onset) < a + DIA) && (!p.expires || endMs(p.expires) > a);
};

function avisos(x: Entendido, e: EntradaExperto): Respuesta {
  if (!e.avisos) return { titulo: 'Todavía no cargaron los avisos oficiales', texto: 'Probá de nuevo en un minuto.', fuente: '' };
  const gs = groupWarnings(warningsAtPoint(e.avisos, e.p.lon, e.p.lat).filter((f) => notExpired(f, e.now) && (!x.ahora || activeAt(f, e.now)) && (!x.fechas.length || x.fechas.some((d) => enDia(f, d)))));
  return {
    titulo: gs.length ? `Hay ${gs.length === 1 ? 'un aviso oficial' : `${gs.length} avisos oficiales`}` : x.fechas.length ? 'No hay avisos oficiales para ese lugar y ese día' : 'No hay avisos oficiales vigentes para ese lugar',
    texto: !gs.length && x.fechas.some((d) => d > fechaLocal(e.now)) ? 'Pueden salir más adelante: los avisos se emiten con poca anticipación.' : undefined,
    puntos: gs.slice(0, 6).map((g) => `${g.kind === 'acp' ? 'Aviso a muy corto plazo' : `Alerta${g.level === 'desconocido' ? '' : ` ${g.level === 'amarillo' ? 'amarilla' : g.level === 'rojo' ? 'roja' : 'naranja'}`}`} por ${sentenceCase(g.event).toLowerCase()}${g.onset && Date.parse(g.onset) > e.now ? `, desde ${whenWord(Date.parse(g.onset), e.now)}` : ''}${g.expires ? `, hasta ${whenWord(endMs(g.expires), e.now)}` : ''}.`),
    fuente: 'SMN en Argentina; en los países vecinos, su organismo oficial.', ir: 'alertas',
  };
}

function rios(e: EntradaExperto): Respuesta {
  if (!e.rios?.length) return { titulo: 'Todavía no tengo la altura de los ríos', texto: 'Tarda un poco en cargar. Probá de nuevo en un minuto.', fuente: '' };
  const xs = cercanas(e.rios.filter((r) => esActual(r, e.now) && r.h !== null), e.p, 60, 3);
  // El INA tarda en cargar cuando el servidor recién arranca: que falte no es que no haya.
  if (!xs.length && !e.rios.some((r) => r.fuente === 'INA')) return { titulo: 'Todavía no cargaron los ríos de Argentina', texto: 'Probá de nuevo en un minuto.', fuente: '' };
  if (!xs.length) return { titulo: 'No hay una escala de río con datos a menos de 60 km', texto: 'Eso no quiere decir que no haya riesgo: los arroyos no se miden.', fuente: 'INA, DMH y SGB.', ir: 'rios' };
  const E = ['normal', 'en atención', 'en alerta', 'en evacuación'];
  const alto = xs.find((r) => enAlerta(r.e));
  return {
    titulo: alto ? `${alto.e.nombre}: ${alto.e.rio}, ${E[alto.e.estado!]}` : 'Cerca no hay ríos medidos en alerta',
    puntos: xs.map(({ e: r, km }) => `${r.rio} en ${r.nombre} (a ${n0(km)} km): ${n1(r.h!)} m${r.estado !== null ? `, ${E[r.estado]}` : ', sin nivel de alerta publicado'}${r.d24 !== null && Math.abs(r.d24) >= 0.05 ? `, ${r.d24 > 0 ? 'subió' : 'bajó'} ${n1(Math.abs(r.d24))} m en 24 h` : ''}${r.pr ? `. Previsto: hasta ${n1(r.pr.max)} m, ${whenWord(Date.parse(r.pr.t), e.now)}` : ''}.`),
    fuente: 'Alturas medidas y previstas por INA, DMH y SGB. Los arroyos y las calles anegadas no se miden.', ir: 'rios',
  };
}

function rayos(e: EntradaExperto): Respuesta {
  const r = e.inicio?.rayos;
  if (!r?.complete) return { titulo: 'Ahora me faltan datos de rayos', texto: 'No puedo asegurar que no haya. Si escuchás truenos, quedate bajo techo.', fuente: '' };
  return {
    titulo: r.within ? 'Sí, hay rayos cerca: quedate bajo techo' : r.nearest ? `El más cercano cayó a ${n0(r.nearest.km)} km` : 'No detecto rayos cerca en la última media hora',
    texto: r.nearest ? `Fue hace ${n0(Math.max(1, r.nearest.minAgo))} min.` : undefined,
    fuente: 'Observado por el satélite GOES-19 (GLM). Puede escaparse alguno: si escuchás truenos, ya estás en peligro.', ir: 'rayos',
  };
}

function cielo(t: 'sol' | 'luna', x: Entendido, e: EntradaExperto): Respuesta {
  const a = e.astro;
  if (!a) return { titulo: 'No pude calcularlo ahora', fuente: '' };
  if (t === 'luna') return { titulo: `Hoy: ${a.luna.nombre.toLowerCase()}`, fuente: 'Calculado para ese lugar.' };
  const otro = x.fechas[0] && x.fechas[0] !== fechaLocal(e.now);
  return { titulo: a.sol.sale !== null && a.sol.sePone !== null ? `Sale a las ${hora(a.sol.sale)} y se pone a las ${hora(a.sol.sePone)}` : 'Hoy el sol no sale o no se pone ahí', texto: otro ? 'Es la hora de hoy; de un día al otro cambia un minuto o dos.' : undefined, fuente: 'Calculado para ese lugar, con el horizonte despejado.' };
}

function medido(e: EntradaExperto): Respuesta {
  const s = e.inicio?.estacion;
  if (!s) return { titulo: 'No hay una estación oficial con datos recientes cerca', fuente: '' };
  return {
    titulo: `${n1(s.temp!)}°${s.cielo ? `, ${s.cielo.toLowerCase()}` : ''}`,
    puntos: [s.st !== null ? `Sensación térmica: ${n0(s.st)}°.` : '', s.hum !== null ? `Humedad: ${n0(s.hum)} %.` : '', s.viento !== null ? `Viento: ${n0(s.viento)} km/h${s.rafaga ? `, ráfagas de ${n0(s.rafaga)} km/h` : ''}.` : '', s.presion !== null && s.presion !== undefined ? `Presión: ${n1(s.presion)} hPa.` : ''].filter(Boolean),
    fuente: `Medido en ${s.nombre} a las ${hora(Date.parse(s.t))}, a ${n0(s.km)} km al ${rumbo(s.hacia)}.`,
  };
}

/** Preguntas que suelen venir después, para tocar. */
function sigue(x: Entendido, e: EntradaExperto): string[] {
  const t = x.temas[0];
  if (!POR_DIA.has(t) || x.cual || x.fechas.length > 1 || x.pasado || x.sinLugar) return [];
  const man = fechaLocal(e.now + DIA), h = new Date(e.now - 3 * 3600_000).getUTCHours();
  const f = x.fechas[0] ?? fechaLocal(e.now);
  const out: string[] = [];
  if (f !== man) out.push('¿Y mañana?');
  if (f <= man && x.parte !== 3 && CON_PARTES.has(t)) out.push('¿Y a la noche?');
  if (t !== 'tormenta' && t !== 'granizo' && f <= fechaLocal(e.now + 2 * DIA)) out.push('¿Y tormentas?');
  if (out.length < 3 && h >= 0) out.push('¿Y el finde?');
  return out.slice(0, 3);
}

/** ¿Hace falta saber qué está pasando ahora (satélite, rayos, estaciones)? Si no, se contesta sin esperarlo. */
export const usaAhora = (x: Entendido, now: number) =>
  x.ahora || ['rayos', 'potencial', 'medido'].includes(x.temas[0]) || (x.temas.some((t) => POR_DIA.has(t)) && (x.cual || !x.fechas.length || x.fechas.includes(fechaLocal(now))));

export function contestar(x: Entendido, e: EntradaExperto): Respuesta {
  const r = responderA(x, e);
  if (!r.entendi) return r;
  return { ...r, ctx: { temas: x.temas, fechas: x.fechas, lugar: x.lugar }, seguir: sigue(x, e) };
}

/** La misma pregunta en dos lugares, uno al lado del otro. */
export function comparar(x: Entendido, a: EntradaExperto, b: EntradaExperto): Respuesta {
  const xs = [contestar({ ...x, lugar2: null }, a), contestar({ ...x, lugar: x.lugar2, lugar2: null }, b)];
  const nom = [x.lugar!.nombre, x.lugar2!.nombre];
  const varios = x.fechas.length > 1 || x.cual;
  // El día ya se lee arriba, en lo que se entendió.
  const corto = (r: Respuesta) => { const s = x.fechas.length === 1 ? r.titulo.replace(/^(Hoy|Mañana|[a-záéíóú]+ \d+)[^:]*: /i, '') : r.titulo; return s.charAt(0).toLowerCase() + s.slice(1); };
  return {
    ...xs[0], ir: undefined, en: undefined, titulo: nom.join(' y '), texto: undefined, entendi: `${entendi({ ...x, lugar: null }, a.now).replace(/ · tu lugar$/, '')} · ${nom.join(' y ')}`,
    puntos: xs.flatMap((r, i) => (varios && r.puntos?.length ? r.puntos.slice(0, 5).map((p) => `${nom[i]}. ${p}`) : [`${nom[i]}: ${corto(r)}.`, ...(r.puntos ?? []).filter((p) => p.startsWith('Ahora:')).map((p) => `${nom[i]}. ${p}`)])),
  };
}

function responderA(x: Entendido, e: EntradaExperto): Respuesta {
  const hoy = fechaLocal(e.now);
  const base = { entendi: entendi(x, e.now) };
  const t = x.temas[0];
  if (x.sinLugar) return { titulo: `No encontré «${x.sinLugar}»`, texto: 'Probá con el nombre completo o con una ciudad cercana.', fuente: 'Busco en las localidades de Argentina y las ciudades principales de los países vecinos.' };
  if (t === 'ruta') return RUTA;
  if (t && x.temas.every((k) => k === 'tornado')) return { ...base, ...SIN_TORNADO, fuente: '' };
  if (t === 'saludo') return { titulo: '¡Hola! Soy Nubi', texto: 'Preguntame por la lluvia, tormentas, granizo, viento, temperatura, ríos o alertas, para el día y la ciudad que quieras. También te explico palabras de meteorología.', fuente: 'Contesto con los datos de Nubento.' };
  if (x.pasado) return { ...base, titulo: 'Solo sé de ahora en adelante', texto: 'Para ver lo que ya pasó, tocá una estación en el mapa: ahí está su historial.', fuente: '' };
  if (t === 'nieve') return { ...base, titulo: 'Todavía no pronostico nieve', texto: 'Te puedo decir la temperatura y la lluvia de ese día. Para nieve, mirá el pronóstico y las alertas del SMN.', fuente: '' };
  if (t === 'aviso') return { ...base, ...avisos(x, e) };
  if (t === 'rio') {
    const r = rios(e);
    if (/sudestada/.test(x.n)) {
      const hay = e.avisos && warningsAtPoint(e.avisos, e.p.lon, e.p.lat).some((f) => notExpired(f, e.now) && /sudestada/i.test(f.properties.event));
      r.puntos = [hay ? 'Hay un aviso oficial por sudestada para ese lugar: miralo en Alertas.' : 'No veo un aviso oficial por sudestada para ese lugar. Yo no la pronostico: solo miro los avisos y la altura del río.', ...(r.puntos ?? [])];
    }
    return { ...base, ...r };
  }
  if (t === 'sol' || t === 'luna') return { ...base, ...cielo(t, x, e) };
  if (t === 'rayos') return { ...base, ...rayos(e) };
  if (t === 'potencial') return { ...base, ...responder('potencial', e) };
  if (t === 'medido' || (t === 'temp' && x.ahora) || (t === 'viento' && x.ahora) || (t === 'tiempo' && x.ahora)) return { ...base, ...medido(e) };

  const soloHoy = !x.cual && x.parte === null && (!x.fechas.length || (x.fechas.length === 1 && x.fechas[0] === hoy));
  // Para hoy, los que ya miran además lo que está pasando ahora.
  if (soloHoy && x.temas.length === 1 && (t === 'lluvia' || t === 'ropa' || t === 'ponerme' || t === 'tormenta' || t === 'severo')) {
    const r = responder(t, e);
    if (t === 'tormenta') {
      const d = dias(e, [hoy])[0];
      if (d) r.puntos = [...(r.puntos ?? []), `Hoy: ${linea('tormenta', d).s.toLowerCase()}.`];
    }
    return { ...base, ...r };
  }
  const temas = x.temas.filter((k) => POR_DIA.has(k));
  const ds = dias(e, x.fechas.length ? x.fechas : x.cual ? null : [hoy]).filter((d) => !x.cual || !SEVEROS.has(t) || !lejano(d));
  const todos = dias(e, null);
  if (!todos.length) return { ...base, titulo: 'Todavía me falta el pronóstico', texto: 'Los modelos no terminaron de cargar. Probá de nuevo en un minuto.', fuente: '' };
  if (!ds.length) return { ...base, titulo: 'Hasta ese día no llego', texto: `Mi pronóstico llega hasta ${nombreDia(todos.at(-1)!.f, e.now)}.`, fuente: FUENTE };
  const usar = temas.length ? temas : (['tiempo'] as Tema[]);
  const filas = ds.map((d) => ({ d, xs: usar.map((k) => linea(k === 'severo' ? 'tormenta' : k, d, d.f === hoy ? e.inicio?.vivo : null)) }));
  const ya: string[] = [], notas: string[] = [];
  // Lo que está pasando ahora va primero, aunque pregunten por la temperatura.
  if (ds.some((d) => d.f === hoy)) {
    const v = veredicto(e);
    if (v.tono === 'rojo' || v.tono === 'naranja') ya.push(`Ahora: ${v.titulo}. ${v.texto}`);
  }
  // Por parte del día: solo hoy y mañana, que es hasta donde los modelos vienen cada 3 h.
  if (ds.length === 1 && !x.cual && usar.some((k) => CON_PARTES.has(k))) {
    const d = ds[0], k0 = usar.find((k) => CON_PARTES.has(k))!, h = new Date(e.now - 3 * 3600_000).getUTCHours();
    const ps = [0, 1, 2, 3].map((k) => ({ k, q: enParte(d, k) })).filter((y): y is { k: number; q: Parte } => !!y.q && !(d.f === hoy && (y.k + 1) * 6 <= h));
    const pide = typeof x.parte === 'number' ? ps.find((y) => y.k === x.parte) : null;
    const L = dayLevel(d.ds);
    const rayo = L.level && (k0 === 'tormenta' || k0 === 'tiempo' || k0 === 'plan' || k0 === 'lluvia') ? [`Ese día: ${LEVEL_TEXT[L.level].toLowerCase()}${consensusDay(d.ds).peakHour !== null ? `; lo más inestable, cerca de las ${consensusDay(d.ds).peakHour} h` : ''}.`] : [];
    if (typeof x.parte === 'number' && d.f === hoy && (x.parte + 1) * 6 <= h) return { ...base, titulo: 'Esa parte del día ya pasó', texto: 'Preguntame por lo que viene, o tocá una estación en el mapa para ver su historial.', fuente: '' };
    if (pide) return { ...base, titulo: `${may(nombreDia(d.f, e.now))} ${PARTES[pide.k]}: ${lineaParte(k0, pide.q)}`, puntos: [...ya, ...rayo], fuente: FUENTE_PARTE };
    if (x.parte === 'hora' && ps.length) return { ...base, titulo: `${may(nombreDia(d.f, e.now))}, por parte del día`, puntos: [...ya, ...ps.map((y) => `${may(PARTES[y.k])}: ${lineaParte(k0, y.q)}.`), ...rayo, 'La hora justa no la puedo saber: si ya viene algo, miralo en el satélite.'], fuente: FUENTE_PARTE, ir: 'lluvia' };
    if (x.parte === null && ps.length > 1 && (k0 === 'lluvia' || k0 === 'plan' || k0 === 'ropa')) {
      const tot = ps.reduce((a, y) => a + y.q.mm, 0), m = ps.reduce((a, b) => (b.q.mm > a.q.mm ? b : a));
      const seco = ps.filter((y) => (y.k === 1 || y.k === 2) && y.q.seco);
      if (k0 !== 'lluvia' && tot >= 0.5 && seco.length) {
        // Llueve ese día, pero no a toda hora.
        const cual = seco.map((y) => PARTES[y.k]).join(' y ');
        return { ...base, titulo: `${may(nombreDia(d.f, e.now))}: mejor ${cual}`, texto: `Ahí los modelos no dan lluvia. En el resto del día sí puede llover${m.k !== 1 && m.k !== 2 ? `, sobre todo ${PARTES[m.k]}` : ''}.`, puntos: [...ya, ...seco.map((y) => `${may(PARTES[y.k])}: unos ${n0(y.q.t)}°.`), ...(L.level ? [`Ojo, ese día: ${LEVEL_TEXT[L.level].toLowerCase()}. Mirá el satélite antes de salir.`] : [])], fuente: FUENTE_PARTE };
      }
      if (tot >= 1 && m.q.mm >= tot * 0.6) notas.push(`Caería sobre todo ${PARTES[m.k]}.`);
    }
  }
  if (x.parte !== null) notas.push('Por parte del día solo puedo decirte la lluvia y la temperatura de hoy y de mañana; esto es del día entero.');
  if (x.temas.includes('tornado')) notas.push(`${SIN_TORNADO.titulo}. ${SIN_TORNADO.texto}`);
  if (/\bhela(r|da|das)?\b/.test(x.n) && ds.every((d) => d.t.tmin !== null && d.t.tmin > 5)) notas.push('No espero heladas.');
  if (ds.some(lejano)) notas.push(usar.some((k) => SEVEROS.has(k)) ? 'El riesgo de granizo y superceldas lo calculo solo para los próximos 3 días.' : 'A más de 3 días puede cambiar bastante: volvé a mirar más cerca de la fecha.');
  if (x.fechas.length > ds.length) notas.push(`Mi pronóstico llega hasta ${nombreDia(todos.at(-1)!.f, e.now)}.`);
  const fuente = FUENTE;
  if (x.cual && (usar[0] === 'temp' || usar[0] === 'viento')) {
    // «¿Cuándo va a hacer calor?»: el día más caluroso (o el más frío, o el de más viento) de los que hay.
    const frio = /\b(fri[oa]|fresco|refresca\w*|hela\w*|minimas?)\b/.test(x.n);
    const v = (d: Dia) => (usar[0] === 'viento' ? kmh(dayProbs(d.ds).cd.gust) : frio ? -(d.t.tmin ?? 99) : (d.t.tmax ?? -99));
    const m = filas.reduce((a, b) => (v(b.d) > v(a.d) ? b : a));
    return { ...base, titulo: `${may(nombreDia(m.d.f, e.now))}: ${m.xs[0].s.charAt(0).toLowerCase()}${m.xs[0].s.slice(1)}`, texto: `Es el día más ${usar[0] === 'viento' ? 'ventoso' : frio ? 'frío' : 'caluroso'} hasta ${nombreDia(ds.at(-1)!.f, e.now)}.`, puntos: [...ya, ...notas], fuente };
  }
  if (x.cual) {
    const si = filas.filter((r) => r.xs[0].c >= 2), quiza = filas.filter((r) => r.xs[0].c === 1);
    const q = si[0] ?? quiza[0];
    return { ...base, titulo: q ? `${si.length ? 'Lo más probable' : 'Con pocas chances'}: ${nombreDia(q.d.f, e.now)}` : `No veo nada hasta ${nombreDia(ds.at(-1)!.f, e.now)}`, puntos: [...ya, ...(q ? filas.filter((r) => r.xs[0].c > 0) : []).map((r) => `${may(nombreDia(r.d.f, e.now))}: ${r.xs[0].s.charAt(0).toLowerCase()}${r.xs[0].s.slice(1)}.`), ...notas], fuente };
  }
  if (filas.length === 1) {
    const [a, ...b] = filas[0].xs;
    const c = consensusDay(filas[0].d.ds);
    const extra = x.temas.includes('severo') && c.cape !== null ? [`CAPE ${n0(c.cape)} J/kg${c.shear !== null ? `, cortante 0–6 km ${n0(c.shear / KT_MS)} nudos` : ''}${c.ship !== null ? `, SHIP ${n1(c.ship)}` : ''}.`] : [];
    return { ...base, titulo: `${may(nombreDia(filas[0].d.f, e.now))}: ${a.s.charAt(0).toLowerCase()}${a.s.slice(1)}`, puntos: [...ya, ...b.map((y) => `${y.s}.`), ...extra, ...notas], fuente };
  }
  return { ...base, titulo: `${usar.map((k) => NOMBRE[k]).join(' y ')}${x.lugar ? ` en ${x.lugar.nombre}` : ''}`, puntos: [...ya, ...filas.map((r) => `${may(nombreDia(r.d.f, e.now))}: ${r.xs.map((y) => y.s.charAt(0).toLowerCase() + y.s.slice(1)).join('; ')}.`), ...notas], fuente };
}

export function dias(e: EntradaExperto, fechas: string[] | null): Dia[] {
  const hoy = fechaLocal(e.now);
  const hay = [...new Set(e.modelos?.models.flatMap((m) => m.days.map((d) => d.date)) ?? [])].filter((f) => f >= hoy).sort();
  return (fechas ? hay.filter((f) => fechas.includes(f)) : hay).map((f) => ({ f, ds: e.modelos!.models.flatMap((m) => m.days.filter((d) => d.date === f)), t: dayTemps(e.modelos!.models, f) }));
}
