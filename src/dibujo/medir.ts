/** Las cuentas de «Medir»: distancias, superficies, velocidad y hora de llegada. Sin mapa ni pantalla. */
import { rumbo } from '../../shared/estaciones.ts';
import { hhmm } from '../capas/logic.ts';
import { aLugar, aPlano, type Punto, type Trazo } from './logica.ts';

const R = 6371.0088, RAD = Math.PI / 180, MIN = 60_000;

/** Kilómetros entre dos lugares, por la superficie de la Tierra. */
export function km(a: Punto, b: Punto): number {
  const s = Math.sin(((b[1] - a[1]) * RAD) / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(((b[0] - a[0]) * RAD) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
export const kmDe = (p: Punto[]) => p.reduce((s, q, i) => (i ? s + km(p[i - 1]!, q) : 0), 0);
/** Hacia dónde va, en grados desde el norte (el de la recta que se ve en el mapa). */
export function gradosDe(a: Punto, b: Punto): number {
  const [x, y] = [aPlano(a), aPlano(b)];
  return (Math.atan2(y[0] - x[0], x[1] - y[1]) / RAD + 360) % 360;
}
/** El lugar que queda a `d` km de `a` en esa dirección. */
export function desde(a: Punto, grados: number, d: number): Punto {
  const g = grados * RAD, k = d / R, la = a[1] * RAD;
  const y = Math.asin(Math.sin(la) * Math.cos(k) + Math.cos(la) * Math.sin(k) * Math.cos(g));
  return [a[0] + Math.atan2(Math.sin(g) * Math.sin(k) * Math.cos(la), Math.cos(k) - Math.sin(la) * Math.sin(y)) / RAD, y / RAD];
}
/** Todos los lugares a `d` km. */
export const vuelta = (a: Punto, d: number): Punto[] => Array.from({ length: 73 }, (_, i) => desde(a, i * 5, d));
/** Superficie en km² (sobre la esfera). */
export function km2(p: Punto[]): number {
  let s = 0;
  p.forEach((a, i) => { const b = p[(i + 1) % p.length]!; s += (b[0] - a[0]) * RAD * (2 + Math.sin(a[1] * RAD) + Math.sin(b[1] * RAD)); });
  return Math.abs((s * R * R) / 2);
}
export function adentro(p: Punto[], x: number, y: number): boolean {
  let si = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [a, b] = [p[i]!, p[j]!];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) si = !si;
  }
  return si;
}
/** Dónde va el cartel de una zona: el centro o, si cae afuera (una zona en forma de U), la primera esquina. */
export function centro(p: Punto[]): Punto {
  const q = p.map(aPlano);
  let s = 0, x = 0, y = 0;
  q.forEach((a, i) => { const b = q[(i + 1) % q.length]!, c = (a[0] - q[0]![0]) * (b[1] - q[0]![1]) - (b[0] - q[0]![0]) * (a[1] - q[0]![1]); s += c; x += c * (a[0] + b[0] + q[0]![0]); y += c * (a[1] + b[1] + q[0]![1]); });
  const c = s ? aLugar([x / (3 * s), y / (3 * s)]) : p[0]!;
  return adentro(p, c[0], c[1]) ? c : p[0]!;
}

/** Cada cuánto van los anillos para que entren tres en el mapa que se ve (`ancho`: km de lado a lado). */
export const PASOS = [1, 2, 5, 10, 25, 50, 100, 200, 500];
export const pasoDe = (ancho: number) => PASOS.findLast((x) => x * 7 <= ancho) ?? PASOS[0]!;

/** El sonido hace unos 340 m por segundo (aire a 15 °C): 3 segundos, 1 km. */
export const KM_S = 0.34;
/** Más lejos que esto casi nunca se escucha el trueno (unos 25 km). */
export const TRUENO_MAX_S = 75;

const n = (x: number, d = 0) => x.toLocaleString('es-AR', { maximumFractionDigits: d });
/** Dos o tres cifras: con el dedo no se marca mejor que eso. */
const redondo = (x: number) => (x < 100 ? x : Number(x.toPrecision(3)));
export const kmTxt = (x: number) => (x < 1 ? `${Math.round(x * 100) * 10} m` : `${n(x, x < 10 ? 1 : 0)} km`);
export const km2Txt = (x: number) => `${n(redondo(x), x < 10 ? 1 : 0)} km²`;
export const durTxt = (min: number) => { const m = Math.max(1, Math.round(min)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const cinco = (t: number) => Math.round(t / (5 * MIN)) * 5 * MIN;

/** Velocidad: los dos lugares ordenados por hora, y cómo se movió. */
export function movimiento(z: Trazo) {
  const [a, b] = z.h![0]! <= z.h![1]! ? [0, 1] : [1, 0], d = km(z.p[a]!, z.p[b]!), min = (z.h![b]! - z.h![a]!) / MIN;
  return { a: z.p[a]!, b: z.p[b]!, t: z.h![b]!, min, kmh: (d / min) * 60, g: gradosDe(z.p[a]!, z.p[b]!) };
}
/** Por dónde pasaría a la media hora, a la hora y a la hora y media, si sigue igual. */
export function proyeccion(z: Trazo): { p: Punto; txt: string }[] {
  const m = movimiento(z);
  return m.kmh < 3 ? [] : [30, 60, 90].map((x) => ({ p: desde(m.b, m.g, (m.kmh * x) / 60), txt: hhmm(m.t + x * MIN) }));
}

/** La ciudad de Buenos Aires, para tener idea del tamaño. */
const CABA_KM2 = 203;
/** Lo medido: el cartel del mapa y la explicación de abajo. */
export function medida(z: Trazo): { corto: string; largo: string } {
  const [a, b] = [z.p[0]!, z.p.at(-1)!];
  if (z.k === 'regla') {
    const t = kmTxt(kmDe(z.p)), r = rumbo(gradosDe(a, b));
    if (z.p.length < 3) return { corto: `${t} al ${r}`, largo: `${t} hacia el ${r} (${n(gradosDe(a, b))}°).` };
    return { corto: t, largo: `${t} en ${z.p.length - 1} tramos. En línea recta, ${kmTxt(km(a, b))} al ${r}.` };
  }
  if (z.k === 'area') {
    const s = km2(z.p), v = s / CABA_KM2;
    return { corto: km2Txt(s), largo: `${km2Txt(s)}, con ${kmTxt(kmDe([...z.p, a]))} de borde.${v >= 2 ? ` Entra ${n(v < 10 ? v : Number(v.toPrecision(2)))} veces la ciudad de Buenos Aires.` : ''}` };
  }
  if (z.k === 'radio') return { corto: kmTxt(km(a, b)), largo: `${kmTxt(km(a, b))} para cada lado. Adentro hay ${km2Txt(km2(vuelta(a, km(a, b))))}.` };
  if (z.k === 'anillos') return { corto: '', largo: `Un anillo cada ${kmTxt(z.v!)}. Acercá el mapa y tocá de nuevo para anillos más chicos.` };
  if (z.k === 'trueno') return { corto: `Rayo a ${kmTxt(z.v!)}`, largo: `El rayo cayó a ${kmTxt(z.v!)}, en algún lugar del círculo. Si escuchás el trueno, te puede alcanzar uno: quedate bajo techo.` };
  if (z.k === 'llega') {
    const d = km(a, b), min = (d / z.v!) * 60;
    return { corto: `${kmTxt(d)} · ${hhmm(cinco(z.h![0]! + min * MIN))}`, largo: `${kmTxt(d)}: tardaría ${durTxt(min)} si viene derecho y no cambia.` };
  }
  if (z.k === 'veloc') {
    const m = movimiento(z);
    if (m.kmh < 3) return { corto: 'Casi quieta', largo: `Casi no se movió en ${durTxt(m.min)}.` };
    const t = `${n(m.kmh)} km/h`;
    return { corto: `${t} al ${rumbo(m.g)}`, largo: `${t} hacia el ${rumbo(m.g)}, medido en ${durTxt(m.min)}. Las horas del mapa son por dónde pasaría si sigue igual.${m.min < 20 ? ' Con más minutos de diferencia sale mejor.' : ''}` };
  }
  return { corto: '', largo: '' };
}
