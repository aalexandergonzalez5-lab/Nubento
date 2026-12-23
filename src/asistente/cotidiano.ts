/**
 * Preguntas de todos los días: «¿hoy se come asado?», «¿lavo el auto?», «¿llevo campera?». Contesta primero sí o no y
 * después por qué, en palabras simples. Son reglas y cortes de Nubento, sin IA y sin red.
 */
import type { Respuesta } from '../../shared/nubi.ts';
import { dayLevel, dayProbs, type Chance } from '../../shared/modelos.ts';
import { endMs, groupWarnings, notExpired, sentenceCase, warningsAtPoint } from '../warnings/logic.ts';
import { n0 } from '../inicio/texto.ts';
import { fechaLocal, type Entendido } from './entender.ts';
import { dias, enParte, entendi, nombreDia, type Dia, type EntradaExperto } from './experto.ts';
import { encima, falta } from './respuestas.ts';

/** 0 sí · 1 con cuidado · 2 mejor no. */
type Nivel = 0 | 1 | 2;
interface Momento {
  /** Parte del día (1 mañana, 2 tarde, 3 noche); null: el día entero. */
  k: number | null;
  cuando: string;
  c: Chance;
  mm: number;
  t: number | null;
  /** Alerta oficial que cae en ese momento. */
  al: { n: Nivel; s: string } | null;
}
interface DiaV {
  d: Dia;
  nom: string;
  raf: number;
  tor: number;
  ms: Momento[];
  /** Lluvia del día siguiente (para lo que tiene que durar). */
  sig: { c: Chance; mm: number } | null;
}
interface Plan {
  id: string;
  re: RegExp;
  /** Partes del día en que se hace. */
  ks: number[];
  si: (q: string) => string;
  ojo: string;
  no: string;
  juez?: (m: Momento, v: DiaV) => [Nivel, string] | null;
  /** Km/h de ráfaga que ya molestan, y que lo arruinan. */
  viento?: [number, number];
  calor?: number;
  tip?: (v: DiaV) => string | null;
}
const may = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const frio = (min: number, no: number, que: string) => (m: Momento): [Nivel, string] | null => (m.t === null ? null : m.t < no ? [2, `va a estar fresco (unos ${n0(m.t)}°)`] : m.t < min ? [1, `va a estar fresco ${que} (unos ${n0(m.t)}°)`] : null);

const PLANES: Plan[] = [
  { id: 'asado', re: /\b(asado|asadito|parrilla|parrillada|choris?|choripan\w*|hamburguesas|disco|vacio)\b/, ks: [2, 3], si: (q) => `Sí, ${q} se come asado`, ojo: 'Dale al asado, pero con techo cerca', no: 'Mejor un asado bajo techo', viento: [45, 65], tip: (v) => (v.raf >= 45 ? 'Hay viento: cuidado con las brasas.' : null) },
  { id: 'pileta', re: /\b(pileta|piscina|pelopincho|natacion)\b/, ks: [2], si: (q) => `Sí, ${q} da para pileta`, ojo: 'Se puede, pero no es un día ideal de pileta', no: 'No es día de pileta', juez: frio(25, 21, 'para meterse'), tip: (v) => (v.tor ? 'Si escuchás un trueno, todos afuera del agua.' : null) },
  { id: 'playa', re: /\b(playa|balneario|costanera|laguna)\b/, ks: [1, 2], si: (q) => `Sí, ${q} está para la playa`, ojo: 'Se puede ir, pero no es un día ideal de playa', no: 'No es día de playa', viento: [40, 60], juez: frio(24, 19, 'para la playa'), tip: (v) => (v.tor ? 'Si escuchás un trueno, salí del agua y de la arena.' : null) },
  { id: 'lavar', re: /\blav\w* (el |la |mi |los )?(auto|coche|moto|camioneta|vidrios|ventanas)\b/, ks: [1, 2, 3], si: () => 'Sí, lavalo tranquilo', ojo: 'Yo esperaría un poco', no: 'No lo laves todavía', juez: (_, v) => (v.sig && v.sig.c >= 2 && v.sig.mm >= 1 ? [2, 'al día siguiente lo más probable es que llueva y te dure poco'] : v.sig?.c ? [1, 'al día siguiente puede llover'] : null) },
  { id: 'pintar', re: /\b(pint(ar|o|amos)|barniz\w*|impermeabiliz\w*|membrana|revocar|hormigon|cemento)\b(?! (para|bien|mal|el dia|la noche))/, ks: [1, 2], si: () => 'Sí, buen momento para hacerlo', ojo: 'Se puede, pero con riesgo de que se moje', no: 'Mejor dejalo para otro día', juez: (_, v) => (v.sig && v.sig.c >= 2 ? [1, 'al día siguiente puede llover y no llegar a secar bien'] : null) },
  { id: 'pasto', re: /\b(cort\w*|pas\w*) (el )?(pasto|cesped|bordeadora)\b/, ks: [1, 2], si: () => 'Sí, aprovechá y cortalo', ojo: 'Se puede, pero mirá el cielo', no: 'Mejor no: el pasto va a estar mojado', calor: 34 },
  { id: 'moto', re: /\b(en|la) moto\b|\bmotito\b/, ks: [1, 2, 3], si: (q) => `Sí, ${q} se puede ir en moto`, ojo: 'Se puede, pero llevá el equipo de lluvia', no: 'Mejor dejá la moto', viento: [40, 55] },
  { id: 'perro', re: /\b(perr\w*|mascota)\b/, ks: [1, 2, 3], si: () => 'Sí, sacalo a pasear', ojo: 'Sí, pero elegí bien el momento', no: 'Mejor una vuelta cortita', calor: 30, tip: (v) => ((v.d.t.tmax ?? 0) >= 30 ? 'Con este calor el piso quema: mejor temprano o cuando baja el sol.' : null) },
  { id: 'bici', re: /\b(bici\w*|pedalear|rollers?|monopatin|skate)\b/, ks: [1, 2, 3], si: (q) => `Sí, ${q} se puede salir a pedalear`, ojo: 'Se puede, pero con cuidado', no: 'Mejor dejá la bici', viento: [40, 60], calor: 33 },
  { id: 'correr', re: /\b(correr|corro|trotar|running|entrenar|gimnasia|caminar|camino|caminata)\b/, ks: [1, 2, 3], si: () => 'Sí, salí a moverte', ojo: 'Se puede, pero elegí bien la hora', no: 'Mejor otro momento', viento: [50, 70], calor: 31, tip: (v) => ((v.d.t.tmax ?? 0) >= 31 ? 'Hace calor: mejor temprano o a la tardecita, y con agua.' : null) },
  { id: 'pesca', re: /\b(pesca|pescar|pesco|lancha|bote|kayak|navegar)\b/, ks: [1, 2, 3], si: (q) => `Sí, ${q} se puede ir a pescar`, ojo: 'Se puede, pero atento al cielo', no: 'Mejor dejalo para otro día', viento: [35, 50], tip: (v) => (v.tor ? 'Con truenos, salí del agua enseguida.' : null) },
  { id: 'partido', re: /\b(partido|partidito|futbol|cancha|padel|tenis|se juega|jugamos)\b/, ks: [1, 2, 3], si: (q) => `Sí, ${q} se juega`, ojo: 'En principio se juega, pero mirá el cielo', no: 'Pinta para suspenderse', viento: [55, 75], calor: 34, tip: (v) => (v.tor ? 'Con truenos no se juega: todos a cubierto.' : null) },
  { id: 'fiesta', re: /\b(cumple\w*|fiesta|casamiento|evento|boda|bautismo|festejo|juntada|birra|birras|cerveza|fernet|terraza|patio|balcon)\b/, ks: [2, 3], si: (q) => `Sí, ${q} se puede hacer afuera`, ojo: 'Se puede afuera, pero con un plan B', no: 'Mejor hacelo bajo techo', viento: [45, 60], juez: frio(16, 9, 'para estar afuera') },
  { id: 'mate', re: /\b(mates?|matear|picnic|plaza|parque)\b/, ks: [1, 2, 3], si: (q) => `Sí, ${q} está para unos mates afuera`, ojo: 'Se puede, pero mirá el cielo', no: 'Mejor los mates adentro', viento: [40, 60], juez: frio(15, 8, 'para estar afuera') },
  { id: 'camping', re: /\b(camping|acampar|carpa)\b/, ks: [1, 2, 3], si: (q) => `Sí, ${q} se puede acampar`, ojo: 'Se puede, pero prepará bien la carpa', no: 'Mejor no acampes', viento: [40, 55], tip: (v) => (v.tor ? 'La carpa no protege de los rayos: tené un edificio o el auto cerca.' : null) },
  { id: 'plan', re: /\b(salir|salgo|salimos|afuera|al aire libre)\b/, ks: [1, 2, 3], si: (q) => `Sí, ${q} está para salir`, ojo: 'Se puede salir, pero prevenido', no: 'Mejor quedate bajo techo', viento: [50, 65], calor: 34 },
];
/** Las que no son un plan: tienen su propia cuenta. */
const SUELTAS: [string, RegExp][] = [
  ['para', /\b(cuando|a que hora|va a|ya) (para|parar|pare|afloja|aflojar|deja|dejar|corta|cortar|termina|terminar)( de)? (llover|la lluvia|la tormenta)\b/],
  ['mojo', /\bme (voy a )?mojo\b|\bme mojar\w*\b/],
  ['sol', /\b(protector|pantalla solar|me quemo|quemarme|bronceador|tomar sol|indice uv|uv)\b/],
  ['mosquitos', /\b(mosquitos?|dengue|repelente)\b/],
  ['luz', /\b(cort\w*|va|ir) la luz\b|\bcorte de luz\b|\bapagon\b/],
  ['guardar', /\b(guard\w*|tap\w*|cubr\w*) (el |la |mi )?(auto|coche|camioneta|moto)\b/],
  ['entrar', /\b(entro|entrar|saco|sacar|levanto|descuelgo|junto) la ropa\b/],
  ['ventana', /\bventanas?\b/],
  ['aire', /\b(prend\w*|pon\w*|uso|usar|necesito) (el )?(aire|ventilador|acondicionado)\b|\baire acondicionado\b/],
  ['estufa', /\b(prend\w*|pon\w*) (la |el )?(estufa|calefaccion|calefactor)\b/],
  ['regar', /\b(regar|riego|rego|regamos)\b/],
  ['paraguas', /\b(paraguas|piloto|impermeable)\b/],
  ['abrigo', /\b(llev\w*|uso|pongo|necesito|hace falta) (la |el |una? )?(campera|camperita|buzo|abrigo|saco|sweater|pulover)\b|\bme abrigo\b|\babrigad[oa]s?\b/],
  ['pesado', /\b(pesad[oa]|bochorno|pegajos[oa]|humedo)\b/],
  ['barrilete', /\bbarriletes?\b/],
  ['hacefrio', /^(y )?(hoy |ahora |manana )?(hace|va a hacer|hara|hay|voy a (pasar|tener)|tengo) (mucho |tanto )?(frio|calor)\b/],
];
/** `temas`: lo que ya se entendió. «¿Llueve en la plaza?» es una pregunta por la lluvia, no por unos mates. */
export function actividad(n: string, temas: readonly string[] = []): string | null {
  const s = SUELTAS.find(([, re]) => re.test(n))?.[0];
  if (s) return s;
  return temas.length && !['plan', 'tiempo'].includes(temas[0]) ? null : (PLANES.find((p) => p.re.test(n))?.id ?? null);
}
const IDS = new Set([...SUELTAS.map(([k]) => k), ...PLANES.map((p) => p.id)]);
export const esActividad = (s: unknown): s is string => typeof s === 'string' && IDS.has(s);

const PARTES = ['a la madrugada', 'a la mañana', 'a la tarde', 'a la noche'];
const FUENTE = 'Según los avisos oficiales y los modelos ECMWF, GFS e ICON: es pronóstico y puede cambiar. El «sí» o «no» es criterio de Nubento.';

/** La alerta oficial más alta que toca esa parte del día (o el día entero). */
function alerta(e: EntradaExperto, f: string, k: number | null): Momento['al'] {
  if (!e.avisos) return null;
  const a = Date.parse(`${f}T00:00:00-03:00`) + (k ?? 0) * 6 * 3600_000, b = a + (k === null ? 24 : 6) * 3600_000;
  const xs = groupWarnings(warningsAtPoint(e.avisos, e.p.lon, e.p.lat).filter((w) => notExpired(w, e.now) && (!w.properties.onset || Date.parse(w.properties.onset) < b) && (!w.properties.expires || endMs(w.properties.expires) > Math.max(a, e.now))))
    .map((g) => ({ n: (g.kind === 'acp' || g.level === 'naranja' || g.level === 'rojo' ? 2 : 1) as Nivel, s: `hay ${g.kind === 'acp' ? 'un aviso a muy corto plazo' : `una alerta${g.level === 'desconocido' ? '' : ` ${g.level === 'amarillo' ? 'amarilla' : g.level === 'rojo' ? 'roja' : 'naranja'}`}`} por ${sentenceCase(g.event).toLowerCase()}` }))
    .sort((x, y) => y.n - x.n);
  return xs[0] ?? null;
}

function ver(e: EntradaExperto, d: Dia, sig: Dia | undefined, ks: number[], parte: Entendido['parte'], asado = false): DiaV {
  const p = dayProbs(d.ds), hoy = d.f === fechaLocal(e.now), h = new Date(e.now - 3 * 3600_000).getUTCHours();
  const nom = nombreDia(d.f, e.now);
  const quiere = typeof parte === 'number' ? [parte] : ks;
  // Una parte que ya casi termina no sirve para planear.
  const ms = quiere
    .filter((k) => !(hoy && (k + 1) * 6 - 1 <= h))
    .map((k) => ({ k, q: enParte(d, k) }))
    .filter((x): x is { k: number; q: NonNullable<typeof x.q> } => !!x.q)
    .map(({ k, q }): Momento => ({ k, cuando: asado && k === 2 && !(hoy && h >= 13) ? 'al mediodía' : PARTES[k], c: q.c, mm: q.mm, t: q.t, al: alerta(e, d.f, k) }));
  const ps = sig ? dayProbs(sig.ds) : null;
  return {
    d, nom, raf: (p.cd.gust ?? 0) * 3.6, tor: dayLevel(d.ds).level, sig: ps ? { c: ps.rain.c, mm: ps.cd.precip ?? 0 } : null,
    ms: ms.length ? ms : [{ k: null, cuando: '', c: p.rain.c, mm: p.cd.precip ?? 0, t: typeof parte === 'number' && parte !== 2 ? d.t.tmin : d.t.tmax, al: alerta(e, d.f, typeof parte === 'number' ? parte : null) }],
  };
}

/** Qué tan bien viene un momento, y por qué. */
function juzgar(p: Plan, m: Momento, v: DiaV): { n: Nivel; por: string[] } {
  const xs: [Nivel, string][] = [];
  if (m.al) xs.push([m.al.n, m.al.s]);
  if (m.c === 3 && m.mm >= 1) xs.push([2, `lo más probable es que llueva${m.mm >= 10 ? ' bastante' : ''}`]);
  else if (m.c >= 2 && m.mm >= 1) xs.push([m.mm >= 5 ? 2 : 1, 'puede llover']);
  else if (m.c) xs.push([1, m.c === 1 ? 'hay pocas chances de lluvia' : 'pueden caer unas gotas']);
  if (v.tor >= 2) xs.push([v.tor === 3 && m.c ? 2 : 1, `puede haber tormentas ${v.tor === 3 ? 'severas' : 'fuertes'}`]);
  if (p.viento && v.raf >= p.viento[0]) xs.push([v.raf >= p.viento[1] ? 2 : 1, `va a haber viento (ráfagas de hasta ${n0(v.raf)} km/h)`]);
  if (p.calor && m.t !== null && m.k !== 3 && Math.max(m.t, m.k === 2 || m.k === null ? (v.d.t.tmax ?? 0) : 0) >= p.calor) xs.push([(v.d.t.tmax ?? 0) >= 38 ? 2 : 1, 'va a hacer mucho calor']);
  const j = p.juez?.(m, v);
  if (j) xs.push(j);
  xs.sort((a, b) => b[0] - a[0]);
  return { n: xs[0]?.[0] ?? 0, por: xs.map((x) => x[1]) };
}
/** «el domingo 27», pero «hoy» y «mañana» solos. */
const con = (s: string) => (/^(hoy|mañana|pasado)/.test(s) ? s : `el ${s}`);
const lista = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}` : (xs[0] ?? ''));
const grados = (v: DiaV, m: Momento) => (m.k !== null && m.t !== null ? `unos ${n0(m.t)}°` : v.d.t.tmin !== null && v.d.t.tmax !== null ? `entre ${n0(v.d.t.tmin)}° y ${n0(v.d.t.tmax)}°` : '');

const ESPERA: Respuesta = { titulo: 'Todavía me falta el pronóstico', texto: 'Los datos no terminaron de cargar. Probá de nuevo en un minuto.', fuente: '' };

export function cotidiano(id: string, x: Entendido, e: EntradaExperto): Respuesta {
  const hoy = fechaLocal(e.now);
  const pie = { ctx: { temas: ['plan'], fechas: x.fechas, lugar: x.lugar, act: id }, seguir: [] as string[] };
  const cabeza = entendi({ ...x, temas: ['plan'] }, e.now).split(' · ').slice(1).join(' · ');
  const listo = (r: Respuesta): Respuesta => ({ ...r, entendi: cabeza || undefined, ...pie, seguir: ['¿Y mañana?', '¿Y el finde?', '¿Va a llover?'].filter((q) => !(q === '¿Y mañana?' && x.fechas.length && x.fechas[0] !== hoy) && !(q === '¿Y el finde?' && x.fechas.length > 1)) });
  // Lo que Nubento no mide, se dice.
  if (id === 'mosquitos') return listo({ titulo: 'De mosquitos no tengo datos', texto: 'Suele haber más unos días después de llover y con calor. Repelente y a vaciar los tachitos con agua.', fuente: 'Consejo general, no es un dato medido.' });
  const todos = dias(e, null);
  if (!todos.length) return listo(ESPERA);
  const parteHoy = x.parte;
  let fs = x.fechas.length ? x.fechas : x.cual ? todos.map((d) => d.f) : [hoy];
  // A la noche tarde, «hoy» ya casi no queda: se contesta por mañana si no dijo cuándo.
  let paso = false;
  const h = new Date(e.now - 3 * 3600_000).getUTCHours();
  if (!x.fechas.length && !x.cual && !x.ahora && parteHoy === null && h >= 22 && PLANES.some((p) => p.id === id)) {
    fs = [fechaLocal(e.now + 86_400_000)];
    paso = true;
  }
  const ds = todos.filter((d) => fs.includes(d.f));
  if (!ds.length) return listo({ titulo: 'Hasta ese día no llego', texto: `Puedo mirar hasta el ${nombreDia(todos.at(-1)!.f, e.now)}. Preguntame de nuevo más cerca de la fecha.`, fuente: '' });
  const conSig = (d: Dia) => todos.find((y) => y.f > d.f && Date.parse(y.f) - Date.parse(d.f) === 86_400_000);
  const plan = PLANES.find((p) => p.id === id);
  const lejos = Date.parse(`${ds.at(-1)!.f}T12:00:00-03:00`) - e.now > 3.5 * 86_400_000 ? 'Falta bastante: volvé a preguntarme más cerca del día.' : null;
  const incluyeYa = ds[0].f === hoy && (x.ahora || parteHoy === null || Math.floor(h / 6) === parteHoy);
  const ya = incluyeYa ? encima(e) : null;
  if (!plan) {
    const una = (d: Dia, y: string | null) => suelta(id, x, e, [ver(e, d, conSig(d), [1, 2, 3], parteHoy)], y, todos);
    const r = una(ds[0], ya);
    if (ds.length > 1 && id !== 'para' && id !== 'sol' && id !== 'luz') return listo({ titulo: may(lista(ds.slice(0, 7).map((d) => nombreDia(d.f, e.now)))), puntos: [...ds.map((d) => { const y = una(d, null); return `${may(nombreDia(d.f, e.now))}: ${y.titulo.charAt(0).toLowerCase()}${y.titulo.slice(1)}${y.texto ? `. ${may(y.texto.replace(`${may(con(nombreDia(d.f, e.now)))}: `, '').replace(/\.$/, ''))}` : ''}.`; }), ...(lejos ? [lejos] : [])], fuente: r.fuente });
    // Una alerta oficial de ese día se dice siempre.
    const al = id === 'sol' ? null : alerta(e, ds[0].f, typeof parteHoy === 'number' ? parteHoy : id === 'ventana' && /\bd[uo]e?rm/.test(x.n) ? 3 : null);
    return listo(al ? { ...r, puntos: [...(r.puntos ?? []), `Ojo: ${al.s}.`] } : r);
  }

  const vs = ds.map((d) => ver(e, d, conSig(d), plan.ks, parteHoy, plan.id === 'asado')).map((v) => ({ v, js: v.ms.map((m) => ({ m, ...juzgar(plan, m, v) })) }));
  if (vs.length > 1) {
    // Varios días: cuál conviene, y uno por renglón.
    const n = (q: (typeof vs)[0]) => Math.min(...q.js.map((j) => j.n));
    const top = Math.min(...vs.map(n)), buenos = vs.filter((q) => n(q) === top);
    const TX = ['sí', 'con cuidado', 'mejor no'];
    return listo({
      titulo: top === 2 ? 'Ninguno de esos días pinta bien' : buenos.length === vs.length ? (top ? 'Se puede, pero con cuidado' : 'Sí, cualquiera de esos días pinta bien') : `Mejor ${lista(buenos.slice(0, 3).map((q) => con(q.v.nom)))}`,
      puntos: [...vs.map((q) => { const j = q.js.reduce((a, b) => (b.n < a.n ? b : a)); return `${may(q.v.nom)}${j.m.k !== null && q.js.length > 1 && q.js.some((y) => y.n !== j.n) ? ` ${j.m.cuando}` : ''}: ${TX[j.n]}${j.por.length ? `, ${j.por[0]}` : ''} (${grados(q.v, j.m)}).`; }), ...(lejos ? [lejos] : [])],
      fuente: FUENTE,
    });
  }
  const [{ v, js }] = vs, mejor = js.reduce((a, b) => (b.n < a.n ? b : a)), peor = js.filter((j) => j.n > mejor.n);
  const q = `${con(v.nom)}${typeof parteHoy === 'number' ? ` ${PARTES[parteHoy]}` : js.length === 1 && mejor.m.k !== null ? ` ${mejor.m.cuando}` : ''}`;
  // Sin avisos o sin ver qué hay ahora, no hay un «sí» rotundo.
  const sinAvisos = !e.avisos && !lejos, sinVer = incluyeYa && !ya ? falta(e) : null;
  const notas = [plan.tip?.(v) ?? null, lejos, v.tor >= 2 && mejor.n < 2 ? 'Mirá el satélite antes de salir.' : null, sinAvisos ? 'No pude ver los avisos oficiales: fijate en Alertas antes.' : null, sinVer].filter((s): s is string => !!s);
  if (ya) return listo({ titulo: mejor.n === 2 ? plan.no : 'Ahora no: esperá un rato', texto: `${ya}.`, puntos: [...(js.length ? [`Más tarde: ${mejor.n === 2 ? 'tampoco pinta bien' : mejor.n ? 'se puede, con cuidado' : 'pinta bien'}${mejor.m.k !== null ? ` ${mejor.m.cuando}` : ''}${mejor.por.length ? ` (${mejor.por[0]})` : ''}.`] : []), 'Si escuchás truenos, quedate bajo techo.'], fuente: `Lo de ahora: satélite, rayos y estaciones. ${FUENTE}`, ir: 'lluvia' });
  if (peor.length && mejor.n < 2) {
    const m = js.filter((j) => j.n === mejor.n).map((j) => j.m.cuando);
    return listo({ titulo: `${mejor.n ? 'Se puede' : 'Sí, pero'} ${lista(m)}`.replace('Sí, pero a', 'Sí, mejor a'), texto: `${may(con(v.nom))} ${lista(peor.map((j) => j.m.cuando))} ${peor[0].por[0]}.${mejor.por.length ? ` ${may(mejor.m.cuando)}, ${mejor.por[0]}.` : ''}`, puntos: [...js.filter((j) => j.n === mejor.n).map((j) => `${may(j.m.cuando)}: ${grados(v, j.m)}.`), ...notas], fuente: FUENTE });
  }
  const g = grados(v, mejor.m);
  return listo({
    titulo: mejor.n === 2 ? plan.no : mejor.n ? plan.ojo : sinAvisos || sinVer ? 'En principio sí, pero me faltan datos' : plan.si(q),
    texto: `${paso ? `Te digo para ${q}: ` : `${may(q)} `}${mejor.por.length ? lista(mejor.por.slice(0, 2)) : 'no espero lluvia'}.${mejor.por.length && !mejor.m.c && mejor.n < 2 ? ' No espero lluvia.' : ''}${g ? ` ${mejor.m.k !== null && js.length === 1 ? 'Van a hacer' : 'Temperatura:'} ${g}.` : ''}`,
    puntos: notas, fuente: FUENTE,
  });
}

function suelta(id: string, x: Entendido, e: EntradaExperto, vs: DiaV[], ya: string | null, todos: Dia[]): Respuesta {
  const v = vs[0], est = e.inicio?.estacion ?? null, hoy = fechaLocal(e.now), esHoy = v.d.f === hoy;
  const ahora = esHoy && x.parte === null ? (est?.st ?? est?.temp ?? null) : null;
  const c = Math.max(...v.ms.map((m) => m.c)) as Chance, mm = v.ms.reduce((a, m) => a + m.mm, 0);
  const moja = v.ms.filter((m) => m.c >= 2 && m.k !== null).map((m) => m.cuando), cuando = moja.length && moja.length < v.ms.length ? ` ${lista(moja)}` : '';
  const q = may(`${con(v.nom)}${typeof x.parte === 'number' ? ` ${PARTES[x.parte]}` : ''}`);
  const frioMin = Math.min(ahora ?? 99, ...v.ms.map((m) => m.t ?? 99)), max = Math.max(ahora ?? -99, ...v.ms.map((m) => m.t ?? -99), x.parte === null ? (v.d.t.tmax ?? -99) : -99);
  const f = { fuente: FUENTE };
  const medido = ahora !== null && est ? `Ahora ${est.st !== null ? 'se sienten' : 'hay'} ${n0(ahora)}° en ${est.nombre}.` : null;
  const llueve = c >= 2 ? `${q} puede llover${cuando}.` : c ? `${q} hay pocas chances de lluvia.` : `${q} no espero lluvia.`;
  switch (id) {
    case 'paraguas': {
      if (ya || c >= 2) return { titulo: v.raf >= 45 ? 'Sí, pero mejor piloto que paraguas' : 'Sí, llevá paraguas', texto: ya ? `${ya}.` : `${llueve}${v.raf >= 45 ? ` Y con viento, de hasta ${n0(v.raf)} km/h.` : ''}`, ...f };
      return { titulo: c ? 'Por las dudas, llevalo' : 'No hace falta paraguas', texto: llueve, puntos: esHoy ? ([falta(e)].filter(Boolean) as string[]) : undefined, ...f };
    }
    case 'abrigo': {
      const t = frioMin;
      return { titulo: t < 12 ? 'Sí, abrigate bien' : t < 18 ? 'Sí, llevá campera' : t < 21 ? 'Llevá un buzo por las dudas' : 'No hace falta abrigo', texto: medido ?? `${q}: entre ${n0(frioMin)}° y ${n0(max)}°.`, puntos: [...(medido && v.d.t.tmin !== null ? [`${q}: lo más fresco, unos ${n0(Math.min(...v.ms.map((m) => m.t ?? 99)))}°.`] : []), ...(c >= 2 ? ['Puede llover: llevá algo para el agua.'] : [])], ...f };
    }
    case 'regar':
      return c >= 2 && mm >= 3 ? { titulo: 'No hace falta: riega la lluvia', texto: llueve, ...f }
        : v.sig && v.sig.c >= 2 && v.sig.mm >= 3 ? { titulo: 'Podés esperar', texto: `Lo más probable es que llueva al día siguiente.`, ...f }
        : { titulo: 'Sí, regá', texto: `${llueve}${max >= 28 ? ' Con calor, mejor temprano o cuando baja el sol.' : ''}`, ...f };
    case 'aire':
      return { titulo: max >= 30 ? 'Sí, lo vas a querer prender' : max >= 26 ? 'Con el ventilador alcanza' : 'No hace falta', texto: medido ?? `${q}: hasta ${n0(max)}°.`, puntos: medido && x.parte === null && v.d.t.tmax !== null && v.d.t.tmax > ahora! ? [`${q} llega a unos ${n0(v.d.t.tmax)}°.`] : undefined, ...f };
    case 'estufa':
      return { titulo: frioMin < 12 ? 'Sí, va a hacer falta' : frioMin < 17 ? 'Un ratito puede venir bien' : 'No hace falta', texto: medido ?? `${q}: lo más fresco, ${n0(frioMin)}°.`, puntos: frioMin < 17 ? ['Dejá siempre una ventana un poquito abierta.'] : undefined, ...f };
    case 'entrar':
    case 'ventana': {
      const rop = id === 'entrar', dormir = /\b(dorm\w*|duermo|noche)\b/.test(x.n), cerrar = /\bcierr\w*|cerrar\b/.test(x.n);
      if (dormir && !rop) {
        // De esta noche a la madrugada.
        const m = todos.find((d) => d.f > v.d.f), n = [enParte(v.d, 3), m ? enParte(m, 0) : null].filter((y) => !!y), cn = Math.max(0, ...n.map((y) => y.c)), t = n.length ? Math.min(...n.map((y) => y.t)) : v.d.t.tmin;
        const mal = cn >= 2 || v.raf >= 50 || !!ya;
        const si = mal ? 'Mejor cerrada' : cn ? 'Entreabierta, por las dudas' : (t ?? 20) < 14 ? 'Mejor cerrada: va a refrescar' : 'Sí, dormí con la ventana abierta';
        return { titulo: si, texto: `${ya ? `${ya}. ` : ''}A la noche ${cn >= 2 ? 'puede llover' : cn ? 'hay pocas chances de lluvia' : 'no espero lluvia'}${t !== null ? `, con unos ${n0(t)}°` : ''}${v.raf >= 50 ? ` y ráfagas de hasta ${n0(v.raf)} km/h` : ''}.`, ...f };
      }
      const mal = !!ya || c >= 2 || v.raf >= 55;
      const T = rop ? ['Sí, entrala', 'Podés dejarla, pero mirá el cielo', 'Dejala tranquilo'] : cerrar || !/\babr\w*|abierta/.test(x.n) ? ['Sí, cerralas', 'Podés dejarlas, pero mirá el cielo', 'No hace falta cerrarlas'] : ['Mejor cerradas', 'Podés abrir, pero mirá el cielo', 'Sí, abrí tranquilo'];
      return { titulo: mal ? T[0] : c ? T[1] : T[2], texto: ya ? `${ya}.` : `${llueve}${v.raf >= 45 ? ` Ráfagas de hasta ${n0(v.raf)} km/h.` : ''}`, ...f };
    }
    case 'guardar': {
      const p = dayProbs(v.d.ds);
      const mal = p.hail.c >= 2 || v.tor >= 2 || (!!ya && /tormenta|rayos/i.test(ya));
      return { titulo: mal ? 'Sí, si podés guardalo' : p.storm.c ? 'Por las dudas, mejor bajo techo' : 'No parece hacer falta', texto: ya ? `${ya}.` : p.hail.c >= 2 ? `${q} puede haber tormentas con granizo.` : v.tor >= 2 ? `${q} puede haber tormentas ${v.tor === 3 ? 'severas' : 'fuertes'}.` : p.storm.c ? `${q} puede haber alguna tormenta, y con cualquiera puede caer granizo chico.` : `${q} no espero tormentas.`, puntos: ['Dónde cae granizo no se puede saber de antemano. Si te agarra, guardate vos primero.'], ...f };
    }
    case 'luz':
      return { titulo: 'Eso no lo puedo saber', texto: v.tor >= 2 || v.raf >= 60 ? `Pero ${q.toLowerCase()} puede haber ${v.tor >= 2 ? `tormentas ${v.tor === 3 ? 'severas' : 'fuertes'}` : 'viento fuerte'}, y con eso a veces se corta. Cargá el celu por las dudas.` : max >= 35 ? 'Con mucho calor a veces se corta. Cargá el celu por las dudas.' : `Por el tiempo no veo nada fuerte ${q.toLowerCase()}.`, ...f };
    case 'sol': {
      const mes = Number(v.d.f.slice(5, 7)), verano = mes >= 10 || mes <= 3;
      return { titulo: verano ? 'Sí, ponete protector' : 'Al mediodía, mejor que sí', texto: `${verano ? 'En esta época el sol pega fuerte, sobre todo de 10 a 16, y también con nubes.' : 'En esta época pega menos, pero al mediodía igual quema.'}`, fuente: 'Consejo general por la época del año: Nubento no mide el índice UV.' };
    }
    case 'pesado': {
      const t = est?.temp ?? null, hum = est?.hum ?? null;
      if (!esHoy || t === null || hum === null) return { titulo: `${q}: hasta ${n0(max)}°`, texto: 'La humedad la sé solo de ahora, no de los días que vienen.', ...f };
      // Punto de rocío (Magnus): desde unos 20° ya se siente pesado.
      const g = Math.log(hum / 100) + (17.62 * t) / (243.12 + t), pr = (243.12 * g) / (17.62 - g);
      return { titulo: pr >= 22 && t >= 24 ? 'Sí, está muy pesado' : pr >= 19 && t >= 23 ? 'Sí, está algo pesado' : 'No, no está pesado', texto: `Hay ${n0(t)}° y ${n0(hum)} % de humedad${est!.st !== null ? `; se sienten ${n0(est!.st)}°` : ''}.`, fuente: `Medido en ${est!.nombre}.` };
    }
    case 'barrilete':
      return { titulo: c >= 2 || v.tor >= 2 || ya ? 'Mejor no: puede haber tormenta o lluvia' : v.raf < 18 ? 'Va a faltar viento' : v.raf <= 45 ? 'Sí, hay viento para remontar' : 'Demasiado viento', texto: `Ráfagas de hasta ${n0(v.raf)} km/h. ${llueve}`, puntos: ['Lejos de los cables, y con truenos ni lo saques.'], ...f };
    case 'hacefrio': {
      const cal = /\bcalor\b/.test(x.n), t = ahora ?? (cal ? max : frioMin);
      const T = t >= 33 ? 'mucho calor' : t >= 27 ? 'calor' : t >= 18 ? 'templado' : t >= 11 ? 'fresco' : 'frío';
      const si = cal ? t >= 27 : t < 18;
      return { titulo: si ? `Sí, ${esHoy && ahora !== null ? 'hace' : 'va a hacer'} ${T === 'fresco' ? 'fresquito' : T}`.replace('hacer fresquito', 'estar fresquito').replace('hace fresquito', 'está fresquito') : `No, ${esHoy && ahora !== null ? 'está' : 'va a estar'} ${T === 'templado' ? 'agradable' : T.includes('calor') ? 'caluroso' : T}`, texto: medido ?? `${q}: unos ${n0(t)}°.`, puntos: v.d.t.tmin !== null && v.d.t.tmax !== null && (ahora === null || ahora <= v.d.t.tmax) ? [`${may(v.nom)}: entre ${n0(v.d.t.tmin)}° y ${n0(v.d.t.tmax)}°.`] : undefined, ...f };
    }
    case 'mojo':
      return ya ? { titulo: 'Sí, lo más probable es que te mojes', texto: `${ya}.`, ...f, ir: 'lluvia' } : { titulo: c >= 2 ? 'Puede ser: llevá paraguas' : c ? 'Lo más probable es que no' : 'No, tranquilo', texto: llueve, puntos: [falta(e)].filter(Boolean) as string[], ...f, ir: 'lluvia' };
    case 'para': {
      // El primer rato sin lluvia en los modelos, de acá a mañana; después, el primer día seco.
      const h = new Date(e.now - 3 * 3600_000).getUTCHours();
      for (const d of todos.slice(0, 2)) for (const k of [0, 1, 2, 3]) {
        if (d.f === hoy && (k + 1) * 6 <= h) continue;
        const p = enParte(d, k);
        if (p?.seco) return d.f === hoy && k === Math.floor(h / 6) ? { titulo: 'Tendría que parar en un rato', texto: `Los modelos no dan más lluvia ${PARTES[k]}.`, ...f, ir: 'lluvia' } : { titulo: `Pararía ${nombreDia(d.f, e.now)} ${PARTES[k]}`, texto: 'Es el primer rato sin lluvia que muestran los modelos. Antes puede parar de a ratos.', puntos: ['La hora justa no se puede saber: mirá el satélite.'], ...f, ir: 'lluvia' };
      }
      const s = todos.find((d) => d.f > hoy && dayProbs(d.ds).rain.c === 0);
      return { titulo: s ? `El primer día sin lluvia sería ${nombreDia(s.f, e.now)}`.replace(/sería (?!mañana|hoy)/, 'sería el ') : 'No veo días secos cerca', texto: 'Hasta entonces puede parar y volver de a ratos.', ...f, ir: 'lluvia' };
    }
  }
  return ESPERA;
}
