/** Lo que Nubi sabe de un sondeo: resumen, cada tema, los índices, los niveles y qué cambió desde el globo anterior. */
import type { Respuesta } from '../../shared/nubi.ts';
import type { PerfilResponse, SondeosResponse } from '../../shared/sondeos.ts';
import { SIGLA_PELIGRO, tipoDe } from '../../shared/sondeo-tipo.ts';
import { analizar, nubes, resumir, shipDe, type TemaSondeo } from '../../shared/sondeo-analisis.ts';
import { cuentas, enP, type Cuentas } from '../../shared/sondeo-calc.ts';
import { n0, n1 } from '../inicio/texto.ts';
import { kmEntre } from '../rios/logic.ts';
import { cuandoSondeo } from './cuando.ts';

export const KM_SONDEO = 400;
type Perfil = (id: string, t: string) => PerfilResponse | null;
const kt = (ms: number) => `${n0(ms / 0.514444)} nudos`;
const MEDIDO = 'Medido, no pronóstico: es el aire a la hora del globo y cambia durante el día. Índices calculados por Nubento.';

/** De qué tema habla la pregunta (ya sin acentos). El orden importa: gana el primero. */
const TEMAS: [RegExp, TemaSondeo][] = [
  [/\b(granizo|piedras?|ship)\b/, 'granizo'],
  [/\b(rafagas?|dcape|viento fuerte|reventon(es)?|downburst)\b/, 'rafagas'],
  [/\b(tapa|cin|inhibicion|inversion|frena\w*|arranca\w*|convectiva|dispar\w*)\b/, 'tapa'],
  [/\b(helicidad|srh|gir[ae]\w*|rota\w*|hodografa)\b/, 'giro'],
  [/\b(cortante|cizalladura|shear|organiz\w*|superceldas?)\b/, 'organizacion'],
  [/\b(cape|energia|inestab\w*|inestable|li|lifted)\b/, 'energia'],
  [/\b(agua|lluvia|llover|pwat|precipitable|inundacion\w*)\b/, 'lluvia'],
  [/\b(nubes?|nublado|humedad|humedo|seco|rocio)\b/, 'humedad'],
];
const SIGUE: Partial<Record<TemaSondeo, string[]>> = {
  granizo: ['¿Puede haber ráfagas?', '¿Hay tapa?', '¿A qué altura está el cero grado?'],
  rafagas: ['¿Puede haber granizo?', '¿Cuánta energía hay?', '¿Se pueden organizar?'],
  tapa: ['¿Cuánta energía hay?', '¿Se pueden organizar?', '¿Qué es la tapa?'],
  giro: ['¿Se pueden organizar?', '¿Cómo se lee la hodógrafa?', '¿Puede haber granizo?'],
  organizacion: ['¿Cuánta energía hay?', '¿Hacia dónde irían las superceldas?', '¿Puede haber granizo?'],
  energia: ['¿Hay tapa?', '¿Se pueden organizar?', '¿Qué es el CAPE?'],
  lluvia: ['¿Había nubes?', '¿Cuánta energía hay?', '¿Cuánto cambió desde el anterior?'],
  humedad: ['¿Cuánta agua hay?', '¿Hay tapa?', '¿Cuánto cambió desde el anterior?'],
};

const RUMBOS = ['norte', 'noreste', 'este', 'sudeste', 'sur', 'sudoeste', 'oeste', 'noroeste'];
const hacia = (r: { u: number; v: number }) => `${kt(Math.hypot(r.u, r.v))} hacia el ${RUMBOS[Math.round((((Math.atan2(r.u, r.v) * 180) / Math.PI + 360) % 360) / 45) % 8]}`;

/** Valores sueltos que se piden por su nombre. */
const DATOS: [RegExp, string, (c: Cuentas, alt: number) => string | null][] = [
  [/\b(cero grados?|0 grados|isoterma|congel\w*)\b/, 'Altura de 0 °C', (c, a) => (c.cero === null ? null : c.cero > 0 ? `${n1((c.cero + a) / 1000)} km sobre el nivel del mar (${n1(c.cero / 1000)} km sobre el suelo)` : 'en el suelo')],
  [/\b(indice k|k index)\b/, 'Índice K', (c) => (c.k === null ? null : `${n0(c.k)} °C`)],
  [/\b(total(es)? (de )?total(es)?|tt)\b/, 'Total de Totales', (c) => (c.tt === null ? null : `${n0(c.tt)} °C`)],
  [/\bshowalter\b/, 'Showalter', (c) => (c.sho === null ? null : `${n1(c.sho)} °C`)],
  [/\bgradiente\b/, 'Gradiente 700–500 hPa', (c) => (c.grad75 === null ? null : `${n1(c.grad75)} °C/km`)],
  [/\b(lcl|base de (la|las) (nube|nubes|tormentas?))\b/, 'Base de la nube (LCL) de la capa mezclada', (c) => (c.mez ? `${n1(c.mez.lcl / 1000)} km sobre el suelo` : null)],
  [/\blfc\b/, 'Arranque libre (LFC) de la capa mezclada', (c) => (c.mez?.lfc == null ? null : `${n1(c.mez.lfc / 1000)} km sobre el suelo`)],
  [/\b(el|techo|topes?)\b.*\b(tormentas?|nubes?|sondeo)\b|\btechos?\b/, 'Techo de las tormentas (EL)', (c) => (c.mez?.el == null ? null : `${n1(c.mez.el / 1000)} km sobre el suelo`)],
  [/\b(hacia donde|para donde|adonde|movimiento|se mueven|moverian|irian)\b/, 'Hacia dónde irían', (c) => (c.media && c.izq && c.der ? `las tormentas comunes, a ${hacia(c.media)}; una supercelda que se desvía a la izquierda, a ${hacia(c.izq)}, y una que se desvía a la derecha, a ${hacia(c.der)}` : null)],
  [/\b(bulbo humedo)\b/, 'Capas casi saturadas', (c) => nubes(c).map(([a, b]) => `de ${n1(a)} a ${n1(b)} km`).join(' y ') || 'ninguna'],
];
const PROPIAS = /\b(que dice|que significa|que muestra|analiz\w*|explica\w*|resum\w*|leeme|interpret\w*|como (esta|viene|es) el (sondeo|aire|ambiente)|severo|severas?|peligro\w*|tormentas?)\b/;
const COMPARA = /\b(cambio|cambios|compar\w*|anterior|diferencia|mas que ayer|que ayer|subio|bajo mas)\b/;
/** Del pronóstico, no del globo: eso lo contesta Nubi con los modelos. */
const FUTURO = /\b(va a|manana|finde|semana|paraguas|llueve|asado|a que hora)\b/;

/** ¿La pregunta es sobre el sondeo que se está mirando? */
export const esDelSondeo = (n: string) => !FUTURO.test(n) && !/\btornados?\b/.test(n) && (/\b(\d{3,4}) ?(hpa|hectopascal\w*)\b/.test(n) || COMPARA.test(n) || PROPIAS.test(n) || DATOS.some(([r]) => r.test(n)) || TEMAS.some(([r]) => r.test(n)) || /\bskew\b|\bsondeos?\b/.test(n));

function comparar(c: Cuentas, q: PerfilResponse, antes: PerfilResponse, now: number): Respuesta {
  const a = cuentas(antes.sondeo.niveles), s = c.perfil[0], sa = a.perfil[0];
  const dif = (k: string, x: number | null | undefined, y: number | null | undefined, u: string, min: number, f = n0) => (x == null || y == null ? '' : Math.abs(x - y) < min ? `${k}: casi igual (${f(x)} ${u}).` : `${k}: ${x > y ? 'subió' : 'bajó'} de ${f(y)} a ${f(x)} ${u}.`);
  const e = (c.mez?.cape ?? 0) - (a.mez?.cape ?? 0);
  return {
    titulo: !c.mez || !a.mez ? 'Esto cambió' : e > 300 ? 'Hay más energía que antes' : e < -300 ? 'Hay menos energía que antes' : 'La energía está parecida',
    texto: `Comparo el globo de ${q.estacion.nombre} de ${cuandoSondeo(q.sondeo.t, now)} con el de ${cuandoSondeo(antes.sondeo.t, now)}.`,
    puntos: [
      dif('Energía (CAPE)', c.mez?.cape, a.mez?.cape, 'J/kg', 100), dif('Tapa (CIN)', c.mez && -c.mez.cin, a.mez && -a.mez.cin, 'J/kg', 15), dif('Cortante 0–6 km', c.cort6 === null ? null : c.cort6 / 0.514444, a.cort6 === null ? null : a.cort6 / 0.514444, 'nudos', 4),
      dif('Agua en la columna', c.agua, a.agua, 'mm', 3), dif('Temperatura en el suelo', s?.t, sa?.t, '°C', 1, n1), dif('Punto de rocío en el suelo', s?.td, sa?.td, '°C', 1, n1), dif('Altura de 0 °C sobre el suelo', c.cero === null ? null : c.cero / 1000, a.cero === null ? null : a.cero / 1000, 'km', 0.2, n1),
    ].filter(Boolean),
    fuente: MEDIDO, seguir: ['¿Cuánta energía hay?', '¿Hay tapa?', '¿Qué dice este sondeo?'],
  };
}

/** Contesta sobre un sondeo. `n`: la pregunta sin acentos ni signos. */
export function contestarSondeo(n: string, q: PerfilResponse, antes: PerfilResponse | null, now: number): Respuesta {
  const c = cuentas(q.sondeo.niveles), e = q.estacion, alt = e.alt, xs = analizar(c), R = resumir(c, xs), T = tipoDe(c, xs);
  const base = { fuente: MEDIDO, ir: 'sondeos' as const, en: { lat: e.lat, lon: e.lon }, sondeo: { id: e.id, t: q.sondeo.t, nombre: e.nombre } };
  const quien = `Lo midió el globo de ${e.nombre} (${cuandoSondeo(q.sondeo.t, now)}).`;
  if (COMPARA.test(n)) return antes ? { ...comparar(c, q, antes, now), ...base } : { ...base, titulo: 'No tengo uno anterior', texto: `De ${e.nombre} no me quedó guardado un sondeo más viejo para comparar.`, seguir: ['¿Qué dice este sondeo?'] };
  const p = Number(/\b(\d{3,4}) ?(hpa|hectopascal\w*)\b/.exec(n)?.[1]);
  if (p) {
    const t = enP(c.perfil, p, 't'), td = enP(c.perfil, p, 'td'), z = enP(c.perfil, p, 'z');
    const w = q.sondeo.niveles.filter((x) => x.dir !== null && Math.abs(x.p - p) <= Math.max(2, p * 0.015)).sort((a, b) => Math.abs(a.p - p) - Math.abs(b.p - p))[0];
    return t === null || td === null || z === null
      ? { ...base, titulo: `El globo no midió en ${p} hPa`, texto: `Va de ${n0(c.perfil[0]?.p ?? 0)} a ${n0(c.perfil.at(-1)?.p ?? 0)} hPa.`, seguir: ['¿Qué dice este sondeo?'] }
      : { ...base, titulo: `En ${p} hPa: ${n1(t)} °C`, texto: `${quien} Ese nivel estaba a ${n0(z + alt)} m sobre el mar.`, puntos: [`Punto de rocío: ${n1(td)} °C.`, w ? `Viento: ${kt(w.v!)}, desde los ${n0(w.dir!)}°.` : 'De ese nivel no mandó el viento.'], seguir: ['¿Y en 500 hPa?', '¿Qué dice este sondeo?'] };
  }
  const d = DATOS.find(([r]) => r.test(n)), v = d?.[2](c, alt);
  if (d) return { ...base, titulo: v ? d[1] : `${d[1]}: no se pudo calcular`, texto: v ? `${v[0].toUpperCase()}${v.slice(1)}. ${quien}` : `A este sondeo le falta algún dato, o no hay energía para tormentas. ${quien}`, seguir: ['¿Qué dice este sondeo?', '¿Cuánta energía hay?'] };
  const id = TEMAS.find(([r]) => r.test(n))?.[1], x = xs.find((y) => y.id === id);
  if (id) {
    if (!x) return { ...base, titulo: 'Eso no se puede saber con este sondeo', texto: `${R.texto} ${quien}`, seguir: ['¿Qué dice este sondeo?'] };
    const otros = xs.filter((y) => y.id !== id && ({ granizo: ['energia', 'tapa'], rafagas: ['energia', 'tapa'], organizacion: ['energia', 'giro'], giro: ['organizacion'], energia: ['tapa', 'organizacion'], tapa: ['energia'], lluvia: ['energia'], humedad: [] } as Record<TemaSondeo, TemaSondeo[]>)[id].includes(y.id));
    return { ...base, titulo: `${x.nombre}: ${x.corto}`, texto: `${x.texto} ${quien}`, puntos: otros.map((y) => `${y.nombre}: ${y.corto}. ${y.texto}`), seguir: SIGUE[id] };
  }
  return { ...base, titulo: `Sondeo de ${e.nombre}`, texto: `${quien} ${R.texto}`, puntos: [...(T ? [`Para qué tormentas daba: ${T.titulo.toLowerCase()}. ${T.texto}${T.top.length ? ` Lo más favorable: ${T.top.map((x) => SIGLA_PELIGRO[x]).join(' y ').toLowerCase()}.` : ''}`] : []), ...xs.map((y) => `${y.nombre}: ${y.corto}. ${y.texto}`)], seguir: ['¿Puede haber granizo?', '¿Cuánto cambió desde el anterior?', '¿Hacia dónde irían las tormentas?', '¿Qué es el CAPE?'] };
}

/** «¿Qué dice el sondeo?»: el globo más cercano de las últimas 26 horas. */
export function sondeoCerca(d: SondeosResponse | null, p: { lat: number; lon: number }, now: number, perfil: Perfil, n = ''): Respuesta {
  if (!d) return { titulo: 'Todavía no tengo los sondeos', texto: 'Tardan un poco en cargar. Probá de nuevo en un minuto.', fuente: '' };
  const x = d.estaciones
    .filter((e) => e.sondeos.length && now - Date.parse(e.sondeos[0].t) < 26 * 3600_000)
    .map((e) => ({ e, km: kmEntre(p, e) }))
    .sort((a, b) => a.km - b.km)[0];
  const q = x && x.km <= KM_SONDEO ? perfil(x.e.id, x.e.sondeos[0].t) : null;
  if (!q) return { titulo: 'No hay un sondeo de hoy cerca', texto: `Ningún observatorio a menos de ${KM_SONDEO} km publicó un globo en las últimas horas.${x ? ` El más cercano es ${x.e.nombre}, a ${n0(x.km)} km.` : ''}`, fuente: 'Sondeos medidos por cada servicio meteorológico, republicados por la NOAA.', ir: 'sondeos', en: p };
  const r = contestarSondeo(n, q, anterior(d, q, perfil), now);
  return x.km > 30 ? { ...r, texto: `${r.texto} Está a ${n0(x.km)} km.` } : r;
}
export function anterior(d: SondeosResponse | null, q: PerfilResponse, perfil: Perfil): PerfilResponse | null {
  const ss = d?.estaciones.find((e) => e.id === q.estacion.id)?.sondeos ?? [], i = ss.findIndex((s) => s.t === q.sondeo.t);
  return i >= 0 && ss[i + 1] ? perfil(q.estacion.id, ss[i + 1].t) : null;
}

/** Para la IA: los mismos datos, en renglones. */
export function datosSondeo(q: PerfilResponse, now: number): string {
  const c = cuentas(q.sondeo.niveles), sh = shipDe(c), T = tipoDe(c);
  return `SONDEO medido en ${q.estacion.nombre} (${cuandoSondeo(q.sondeo.t, now)}; no es pronóstico):\n- En resumen: ${resumir(c).texto}${T ? ` Tipo: ${T.titulo.toLowerCase()}. ${T.texto}` : ''}\n${analizar(c).map((y) => `- ${y.nombre}: ${y.corto}. ${y.texto}`).join('\n')}${sh === null ? '' : `\n- SHIP ${n1(sh)}`}`;
}
