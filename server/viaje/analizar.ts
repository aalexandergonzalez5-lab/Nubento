/**
 * El tiempo a lo largo de un recorrido, a la hora en que se pasaría por cada punto. Sin red: los datos ya los tiene el
 * servidor. Nunca dice que un camino es seguro: solo qué se ve en los datos y qué falta.
 */
import type { WarningFeature } from '../../shared/warnings.ts';
import type { SatStorm } from '../../shared/tormentas-sat.ts';
import type { EstacionMeteo } from '../../shared/estaciones.ts';
import type { RutaViaje, Tramo } from '../../shared/viaje.ts';
import { SAFE_KM } from '../../shared/rayos.ts';
import { esActual, metros, rioTexto, type EstacionRio } from '../../shared/rios.ts';
import { LEVEL_TEXT, consensus, dayLevel, type ModelsPointResponse } from '../../shared/modelos.ts';
import { LEVEL_LABEL, acpType, activeAt, sentenceCase, warningsAtPoint } from '../../src/warnings/logic.ts';
import { distKm, distToHull } from '../push/reglas.ts';
import type { Recorrido } from './rutas.ts';

export interface DatosViaje {
  now: number;
  avisos: WarningFeature[] | null;
  tormentas: { hora: number; lista: SatStorm[] } | null;
  /** Rayos de los últimos 15 min; null: no están completos. */
  rayos: { lon: number; lat: number; t: number }[] | null;
  rios: EstacionRio[] | null;
  estaciones: EstacionMeteo[];
  modelos: ((lon: number, lat: number) => ModelsPointResponse) | null;
  lugar: (lon: number, lat: number) => string | null;
}
/** Hasta cuándo vale mover una tormenta en línea recta (criterio de Nubento: después cambia demasiado). */
export const TORMENTA_MIN = 90;
const RIO_KM = 8, ESTACION_KM = 25, OBSERVADO_MIN = 90;
const MIN = 60_000;
const n0 = (x: number) => Math.round(x).toLocaleString('es-AR');
const local = (t: number) => new Date(t - 3 * 3600_000);

export interface Punto {
  lon: number;
  lat: number;
  km: number;
  min: number;
}
/** Puntos cada `cada` km con la hora de paso, y el principio y el final. */
export function puntos(r: Recorrido, cada: number): Punto[] {
  const out: Punto[] = [];
  let km = 0, s = 0, prox = 0, ult: Punto | null = null;
  for (const p of r.pasos) {
    let largo = 0;
    for (let i = 1; i < p.pts.length; i++) largo += distKm(...p.pts[i - 1], ...p.pts[i]);
    let hecho = 0;
    p.pts.forEach((x, i) => {
      if (i) {
        const [a, b] = [p.pts[i - 1], x];
        const d = distKm(...a, ...b);
        // En las rectas largas de la pampa hay un solo tramo de muchos km: se reparte.
        while (d > 0 && km + hecho + d >= prox) {
          const f = Math.max(0, (prox - km - hecho) / d);
          out.push({ lon: a[0] + (b[0] - a[0]) * f, lat: a[1] + (b[1] - a[1]) * f, km: prox, min: (s + (p.s * (hecho + d * f)) / (largo || 1)) / 60 });
          prox += cada;
        }
        hecho += d;
      }
      ult = { lon: x[0], lat: x[1], km: km + hecho, min: (s + (largo ? (p.s * hecho) / largo : p.s)) / 60 };
    });
    km += hecho;
    s += p.s;
  }
  const u = ult as Punto | null;
  if (u && (!out.length || u.km - out[out.length - 1].km > 0.5)) out.push(u);
  return out;
}

/** Saca los puntos que casi no cambian la línea (Douglas-Peucker, ~80 m), para mandarla liviana. */
export function simplificar(ps: [number, number][], tol = 0.0008): [number, number][] {
  if (ps.length < 3) return ps;
  const deja = new Uint8Array(ps.length);
  deja[0] = deja[ps.length - 1] = 1;
  const pila: [number, number][] = [[0, ps.length - 1]];
  while (pila.length) {
    const [a, b] = pila.pop()!;
    const [x1, y1] = ps[a], [x2, y2] = ps[b];
    const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy || 1e-12;
    let m = -1, top = tol * tol;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((ps[i][0] - x1) * dx + (ps[i][1] - y1) * dy) / l));
      const d = (ps[i][0] - x1 - t * dx) ** 2 + (ps[i][1] - y1 - t * dy) ** 2;
      if (d > top) [m, top] = [i, d];
    }
    if (m > 0) {
      deja[m] = 1;
      pila.push([a, m], [m, b]);
    }
  }
  return ps.filter((_, i) => deja[i]).map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]);
}

/** Las rutas por las que más se anda. */
export function via(r: Recorrido): string {
  const m = new Map<string, number>();
  for (const p of r.pasos) {
    const k = (p.ref || p.nombre).split(/[;,]/)[0].trim();
    if (k) m.set(k, (m.get(k) ?? 0) + p.m);
  }
  const xs = [...m].sort((a, b) => b[1] - a[1]);
  const top = xs.filter(([, d], i) => i === 0 || d > r.m * 0.15).slice(0, 3).map(([k]) => k.replace(/^(RN|RP)\s*(\w+)$/, '$1 $2'));
  return top.length > 1 ? `${top.slice(0, -1).join(', ')} y ${top[top.length - 1]}` : (top[0] ?? 'Camino sin nombre');
}

type Hallado = Pick<Tramo, 'que' | 'clase' | 'nivel' | 'titulo' | 'detalle'> & { k: string };
const NIVEL = { rojo: 3, naranja: 2, amarillo: 1, desconocido: 1 } as const;
const PARTE = ['a la madrugada', 'a la mañana', 'a la tarde', 'a la noche'];

function enPunto(p: Punto, t: number, d: DatosViaje, mod: ModelsPointResponse | null): Hallado[] {
  const out: Hallado[] = [];
  const falta = (t - d.now) / MIN;
  // «Temperaturas extremas calor - alerta amarilla»: el nivel ya se dice aparte.
  const evento = (x: string) => sentenceCase(x.replace(/\s*[-–]\s*alerta\s+\S+\s*$/i, '')).toLowerCase();
  for (const f of d.avisos ? warningsAtPoint(d.avisos, p.lon, p.lat) : []) {
    if (!activeAt(f, t)) continue;
    const w = f.properties, org = w.organismo ?? 'SMN';
    if (w.kind === 'acp') out.push({ k: `acp|${w.event}`, que: 'acp', clase: 'oficial', nivel: 3, titulo: `Aviso a corto plazo: ${sentenceCase(w.event).toLowerCase()}`, detalle: `Del ${org}. La tormenta ya se detectó.${acpType(w.event) === 'severas' ? ' Es de las severas.' : ''}` });
    else out.push({ k: `al|${w.level}|${w.event}`, que: 'alerta', clase: 'oficial', nivel: NIVEL[w.level], titulo: `Alerta${w.level === 'desconocido' ? '' : ` ${LEVEL_LABEL[w.level].toLowerCase()}`} por ${evento(w.event)}`, detalle: `Del ${org}, para la hora en que pasarías.` });
  }
  if (d.tormentas) {
    const lleva = (t - d.tormentas.hora) / MIN;
    if (falta <= TORMENTA_MIN)
      for (const s of d.tormentas.lista) {
        if (!s.flashes10) continue;
        // Sin movimiento conocido solo se usa dónde está, y para lo inmediato.
        if (!s.motion && falta > 30) continue;
        const km = s.motion ? (s.motion.kmh * lleva) / 60 : 0, r = ((s.motion?.heading ?? 0) * Math.PI) / 180;
        // Mover la tormenta hacia adelante es lo mismo que mover el punto hacia atrás.
        const lat = p.lat - (km * Math.cos(r)) / 110.57, lon = p.lon - (km * Math.sin(r)) / (111.32 * Math.cos((p.lat * Math.PI) / 180));
        if (distToHull(lon, lat, s.hull, s.cx, s.cy) > SAFE_KM) continue;
        const fuerte = s.signals.length >= 2;
        out.push({ k: `t|${fuerte}`, que: 'tormenta', clase: falta <= 15 ? 'medido' : 'estimado', nivel: fuerte ? 3 : 2, titulo: fuerte ? 'Tormenta fuerte con rayos' : 'Tormenta con rayos', detalle: falta <= 15 ? 'El satélite ve su nube encima del camino o a menos de 16 km.' : 'Si sigue con el rumbo y la velocidad que lleva; puede cambiar.' });
        break;
      }
  }
  if (d.rayos && falta <= 30) {
    const n = d.rayos.filter((x) => Math.abs(x.lat - p.lat) < 0.2 && distKm(x.lon, x.lat, p.lon, p.lat) <= SAFE_KM).length;
    if (n) out.push({ k: 'r', que: 'rayos', clase: 'medido', nivel: 2, titulo: 'Rayos ahora mismo', detalle: 'Cayeron a menos de 16 km en los últimos 15 min.' });
  }
  for (const e of d.rios ?? []) {
    if ((e.estado ?? 0) < 2 || e.lat === null || e.lon === null || !esActual(e, d.now) || Math.abs(e.lat - p.lat) > 0.1 || distKm(e.lon, e.lat, p.lon, p.lat) > RIO_KM) continue;
    out.push({ k: `rio|${e.id}`, que: 'rio', clase: 'medido', nivel: e.estado === 3 ? 2 : 1, titulo: `${rioTexto(e.rio).replace(/^./, (x) => x.toUpperCase())} crecido en ${e.nombre}`, detalle: `${e.h !== null ? `${metros(e.h)}, ` : ''}${e.estado === 3 ? 'en nivel de evacuación' : 'en nivel de alerta'}. No sabemos si llega a la ruta.` });
  }
  if (falta <= OBSERVADO_MIN)
    for (const e of d.estaciones) {
      if (Math.abs(e.lat - p.lat) > 0.3 || d.now - Date.parse(e.t) > 2 * 3600_000 || distKm(e.lon, e.lat, p.lon, p.lat) > ESTACION_KM) continue;
      const que = /niebla|neblina|humo|polvo|arena/i.exec(e.cielo ?? '')?.[0].toLowerCase();
      if (que) out.push({ k: `nie|${que}`, que: 'niebla', clase: 'medido', nivel: que === 'neblina' ? 1 : 2, titulo: `${que.replace(/^./, (x) => x.toUpperCase())}: puede haber poca visibilidad`, detalle: `Lo informa la estación ${e.nombre}.` });
      if ((e.rafaga ?? 0) >= 60) out.push({ k: 'vm', que: 'viento', clase: 'medido', nivel: e.rafaga! >= 80 ? 2 : 1, titulo: 'Viento fuerte', detalle: `Ráfagas de ${n0(e.rafaga!)} km/h en ${e.nombre}.` });
    }
  if (mod) {
    const l = local(t), date = l.toISOString().slice(0, 10), parte = Math.floor(l.getUTCHours() / 6);
    const ds = mod.models.flatMap((m) => m.days.filter((x) => x.date === date));
    const mm = consensus(ds.map((x) => x.partes?.[parte]?.mm ?? null));
    if (mm !== null && mm >= 5) out.push({ k: 'mm', que: 'lluvia', clase: 'pronostico', nivel: mm >= 20 ? 2 : 1, titulo: mm >= 20 ? 'Mucha lluvia' : 'Lluvia', detalle: `Unos ${n0(mm)} mm ${PARTE[parte]}, según los modelos.` });
    const g = consensus(ds.map((x) => x.gust));
    if (g !== null && g * 3.6 >= 65) out.push({ k: 'vg', que: 'viento', clase: 'pronostico', nivel: g * 3.6 >= 85 ? 2 : 1, titulo: 'Viento fuerte', detalle: `Ráfagas de unos ${n0(g * 3.6)} km/h en algún momento de ese día.` });
    const L = dayLevel(ds);
    if (L.level >= 2) out.push({ k: `amb|${L.level}`, que: 'ambiente', clase: 'pronostico', nivel: L.level === 3 ? 2 : 1, titulo: LEVEL_TEXT[L.level], detalle: `Es del día entero, no de la hora en que pasás (${L.wet} de ${L.of} modelos).` });
  }
  return out;
}

export function analizar(r: Recorrido, salida: number, d: DatosViaje): RutaViaje {
  const cada = Math.max(5, r.m / 1000 / 90);
  const ps = puntos(r, cada);
  const abiertos = new Map<string, { h: Hallado; a: Punto; b: Punto; i: number }>();
  const hechos: { h: Hallado; a: Punto; b: Punto }[] = [];
  let mod: ModelsPointResponse | null = null, modKm = -99;
  ps.forEach((p, i) => {
    const t = salida + p.min * MIN;
    // La casilla de los modelos es de ~25 km: no hace falta mirarla en cada punto.
    if (d.modelos && p.km - modKm >= 20) [mod, modKm] = [d.modelos(p.lon, p.lat), p.km];
    const visto = new Set<string>();
    for (const h of enPunto(p, t, d, mod)) {
      if (visto.has(h.k)) continue;
      visto.add(h.k);
      const y = abiertos.get(h.k);
      // Un hueco de un punto o dos no parte el tramo en dos.
      if (y && i - y.i <= 3) {
        y.b = p;
        y.i = i;
        if (h.clase === 'medido') y.h = h;
      } else {
        if (y) hechos.push(y);
        abiertos.set(h.k, { h, a: p, b: p, i });
      }
    }
  });
  hechos.push(...abiertos.values());
  const total = ps[ps.length - 1]?.km ?? 0;
  const tramos: Tramo[] = hechos
    .map(({ h: { k: _, ...h }, a, b }) => ({
      ...h,
      desde: Math.round(a.km), hasta: Math.round(Math.min(total, b.km + (b.km < total ? cada / 2 : 0))),
      entra: new Date(salida + a.min * MIN).toISOString(), sale: new Date(salida + b.min * MIN).toISOString(),
      lugares: [...new Set([d.lugar(a.lon, a.lat), d.lugar(b.lon, b.lat)].filter((x): x is string => !!x))],
    }))
    .sort((a, b) => b.nivel - a.nivel || a.desde - b.desde);
  const nivel = (tramos[0]?.nivel ?? 0) as RutaViaje['nivel'];
  const peor = tramos[0];
  const ciego = !d.avisos || !d.tormentas;
  return {
    via: via(r), km: Math.round(r.m / 1000), min: Math.round(r.s / 60), llegada: new Date(salida + r.s * 1000).toISOString(),
    linea: simplificar(r.pasos.flatMap((p) => p.pts)), tramos, nivel,
    titulo: nivel === 3 ? 'Mejor no salgas a esa hora' : nivel === 2 ? 'Hay peligros en el camino' : nivel === 1 ? 'Salí con atención' : ciego ? 'Todavía me faltan datos' : 'No aparece nada fuerte en nuestros datos',
    texto: nivel === 3 ? `${peor.titulo}. Si podés, esperá a que pase.` : nivel === 2 ? `${peor.titulo}. Pensá en cambiar la hora y mirá el radar antes de salir.` : nivel === 1 ? 'Mirá qué puede haber y en qué parte.' : ciego ? 'Esperá un minuto y volvé a probar.' : 'Eso no quiere decir que no haya riesgos: mirá abajo lo que no sabemos.',
  };
}

export function faltantes(d: DatosViaje, llegaTarde: number): string[] {
  return [
    'Cortes, accidentes, tránsito y estado del asfalto: no tenemos ese dato. Consultá a Vialidad antes de salir.',
    'Agua sobre la ruta: tampoco la vemos. Si hay agua cruzando el camino, no pases.',
    ...(d.tormentas && (llegaTarde - d.now) / MIN > TORMENTA_MIN ? ['Dónde van a estar las tormentas más allá de una hora y media: no se puede saber. Volvé a mirar en el camino, cuando pares.'] : []),
    ...(d.tormentas ? [] : ['Las tormentas por satélite no cargaron.']),
    ...(d.rayos ? [] : ['Los rayos no están completos en este momento.']),
    ...(d.avisos ? [] : ['Los avisos oficiales no cargaron.']),
    ...(d.estaciones.length ? [] : ['Las estaciones no cargaron: no sabemos si hay niebla.']),
    ...(d.rios ? [] : ['La altura de los ríos no cargó.']),
    ...(d.modelos ? [] : ['El pronóstico de los modelos no está disponible.']),
  ];
}
