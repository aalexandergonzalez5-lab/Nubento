/** Lo que dice la pantalla de inicio, en palabras (sin DOM: se prueba solo). */
import { llegadaTxt } from '../../shared/inicio.ts';
import { horaMinuto, numero } from '../../shared/formato.ts';
import { CLASE_TEXT, SISTEMA_TEXT } from '../../shared/peligros.ts';
import { TZ, LEVEL_LABEL, acpType, endMs, groupWarnings, activeAt, sentenceCase, warningsAtPoint, whenWord } from '../warnings/logic.ts';
import type { WarningFeature } from '../../shared/warnings.ts';
import { SAFE_KM, SAFE_WAIT_MIN, type NearLightning } from '../../shared/rayos.ts';
import { ALREDEDOR_KM, type InicioResponse, type TormentaCerca } from '../../shared/inicio.ts';
import { rumbo, type PuntoHist } from '../../shared/estaciones.ts';
import { nivelTexto, dayLevel, consensusDay, type ModelsPointResponse } from '../../shared/modelos.ts';

export const n0 = (x: number) => numero(Math.round(x)).replace('-', '−');
export const n1 = (x: number) => (Math.round(x * 10) / 10).toString().replace('.', ',').replace('-', '−');
export const hora = (t: number) => horaMinuto(t);
export const fecha = (t: number) => new Date(t).toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ }).replace(/\./g, '').replace(',', '');
const HORA = 3600_000;

export type Tono = 'rojo' | 'naranja' | 'amarillo' | 'calmo' | 'info';
export interface Veredicto {
  tono: Tono;
  titulo: string;
  texto: string;
  /** Adónde lleva tocarlo. */
  ir: 'lluvia' | 'acp' | 'alertas' | 'rayos' | 'tormentas' | null;
}

export interface EntradaVeredicto {
  now: number;
  p: { lon: number; lat: number };
  inicio: InicioResponse | null;
  avisos: WarningFeature[] | null;
  modelos: ModelsPointResponse | null;
  /** El rayo más cercano ya se muestra aparte: no se repite en el texto. */
  sinRayo?: boolean;
}

const sinDibujos = (t: string) => t.replace(/\p{Extended_Pictographic}\uFE0F?\s?/gu, '').split(' · ').join(', ');
export const nombreTormenta = (t: Pick<TormentaCerca, 'clase' | 'grande'>) => (t.grande ? SISTEMA_TEXT : CLASE_TEXT)[t.clase];

/** De lo más urgente a lo menos: aviso del SMN a corto plazo, rayos encima, tormenta que viene, alerta, y lo que puede pasar hoy. */
export function veredicto({ now, p, inicio, avisos, modelos, sinRayo }: EntradaVeredicto): Veredicto {
  const acaTodos = avisos ? warningsAtPoint(avisos, p.lon, p.lat) : [];
  const aca = acaTodos.filter((f) => activeAt(f, now));
  const gs = groupWarnings(aca);
  const acp = gs.filter((g) => g.kind === 'acp').sort((a, b) => Number(acpType(b.event) === 'severas') - Number(acpType(a.event) === 'severas'))[0];
  const r = inicio?.rayos ?? null;
  const viene = (inicio?.tormentas?.lista ?? []).filter((t) => t.eta !== null).sort((a, b) => Number(b.firme !== false) - Number(a.firme !== false) || Number(b.clase >= 2) - Number(a.clase >= 2) || a.eta! - b.eta!)[0] ?? null;
  const desde = Date.parse(inicio?.generado ?? '') || now, puede = viene?.firme === false;
  const vieneTxt = viene ? `${viene.baja ? 'Se está debilitando y puede no llegar. Si llega, sería' : puede ? 'No es seguro que llegue. Si sigue así, sería' : 'Llegaría'} ${llegadaTxt(desde, viene.eta!, hora)}, desde el ${rumbo(viene.hacia)}.${viene.riesgos ? ` Podría traer ${sinDibujos(viene.riesgos)}.` : ''}` : '';
  // Una tormenta fuerte que ya está en el lugar.
  const ya = inicio?.vivo && !inicio.vivo.eta && inicio.vivo.clase ? inicio.vivo : null;
  const yaTrae = inicio?.tormentas?.lista.find((t) => t.id === ya?.id)?.riesgos ?? null;
  const yaTxt = yaTrae ? `Podría traer ${sinDibujos(yaTrae)}.` : '';
  if (acp)
    return {
      tono: 'rojo', ir: 'acp',
      titulo: `Aviso urgente del SMN: ${sentenceCase(acp.event).toLowerCase()}`,
      texto: `${acp.expires ? `Vale hasta ${whenWord(endMs(acp.expires), now)}. ` : ''}${r?.within ? `El último rayo a menos de ${SAFE_KM} km cayó hace ${n0(Math.max(1, r.within.lastMin))} min. ` : ''}${vieneTxt || 'Quedate bajo techo y lejos de ventanas.'}`,
    };
  if (r?.within) {
    const falta = Math.max(1, Math.ceil(SAFE_WAIT_MIN - r.within.lastMin));
    return {
      tono: 'rojo', ir: 'rayos',
      titulo: `${ya ? `${CLASE_TEXT[ya.clase]} en tu zona` : viene && !puede && viene.clase >= 2 ? `Viene una ${CLASE_TEXT[viene.clase].toLowerCase()}` : 'Hay rayos cerca'}: quedate bajo techo`,
      texto: `${ya && yaTxt ? `${yaTxt} ` : !ya && viene ? `${vieneTxt} ` : ''}Cayó un rayo a unos ${n0(r.nearest?.km ?? r.within.km)} km. Si no hay otro, podés salir en ${falta} min (30 min sin rayos cerca).`,
    };
  }
  if (ya) return { tono: ya.clase >= 2 ? 'rojo' : 'naranja', ir: 'tormentas', titulo: `${CLASE_TEXT[ya.clase]} en tu zona: quedate bajo techo`, texto: `${yaTxt} Miralo en el satélite.`.trim() };
  if (viene && puede) return { tono: viene.clase >= 2 && !viene.baja ? 'naranja' : 'amarillo', ir: 'tormentas', titulo: `${CLASE_TEXT[viene.clase]} a ${n0(viene.km)} km: ${viene.baja ? 'se está debilitando' : 'podría llegar'}`, texto: vieneTxt };
  if (viene) return { tono: viene.clase >= 2 ? 'rojo' : 'naranja', ir: 'tormentas', titulo: `Viene una ${CLASE_TEXT[viene.clase].toLowerCase()}`, texto: vieneTxt };
  const encima = inicio?.tormentas?.lista.find((t) => t.km === 0) ?? null;
  const alerta = gs.filter((g) => g.kind !== 'acp').sort((a, b) => NIV[b.level] - NIV[a.level])[0];
  const rayoTxt = !sinRayo && r?.nearest && r.nearest.km <= ALREDEDOR_KM ? `El rayo más cercano cayó a ${n0(r.nearest.km)} km, hace ${n0(Math.max(1, r.nearest.minAgo))} min.` : '';
  if (alerta)
    return {
      tono: alerta.level === 'rojo' ? 'rojo' : alerta.level === 'naranja' ? 'naranja' : 'amarillo', ir: 'alertas',
      titulo: `Alerta${alerta.level === 'desconocido' ? '' : ` ${LEVEL_LABEL[alerta.level].toLowerCase()}`} por ${sentenceCase(alerta.event).toLowerCase()}`,
      texto: `${alerta.expires ? `Vale hasta ${whenWord(endMs(alerta.expires), now)}. ` : ''}${rayoTxt || (inicio?.tormentas ? 'Por ahora no hay tormentas viniendo hacia tu zona.' : '')}`.trim(),
    };
  if (encima)
    return { tono: 'amarillo', ir: 'tormentas', titulo: 'Estás debajo de la nube de una tormenta', texto: `${rayoTxt || (sinRayo ? '' : 'No hubo rayos a menos de 150 km en la última media hora.')} Puede llover o acercarse: miralo en el satélite.`.trim() };
  const luego = groupWarnings(acaTodos.filter((f) => f.properties.onset && Date.parse(f.properties.onset) > now && Date.parse(f.properties.onset) - now < 36 * HORA))[0];
  if (luego)
    return {
      tono: 'amarillo', ir: 'alertas',
      titulo: `Tranquilo ahora, pero hay alerta para ${whenWord(Date.parse(luego.onset!), now)}`,
      texto: `${LEVEL_LABEL[luego.level]} por ${sentenceCase(luego.event).toLowerCase()}. ${rayoTxt}`.trim(),
    };
  // Nada encima: lo que dan los modelos para hoy. Sin datos, no se dice que está tranquilo.
  if (!inicio) return { tono: 'info', ir: null, titulo: 'Mirando qué hay en tu zona…', texto: 'Juntando estaciones, satélite, rayos y avisos oficiales.' };
  const hoy = new Date(now - 3 * HORA).toISOString().slice(0, 10);
  const ds = modelos?.models.flatMap((m) => m.days.filter((d) => d.date === hoy)) ?? [];
  const L = ds.length ? dayLevel(ds) : null;
  const pico = ds.length ? consensusDay(ds).peakHour : null;
  const despues = L && L.level > 0 ? `${nivelTexto(L)} hoy según ${L.wet} de ${L.of} modelos${pico !== null ? `, más cerca de las ${pico} h` : ''}.` : '';
  const falta = [inicio.tormentas ? '' : 'el satélite', r?.complete ? '' : 'los rayos', avisos ? '' : 'los avisos oficiales'].filter(Boolean);
  if (falta.length)
    return { tono: 'info', ir: null, titulo: 'Por ahora no vemos nada cerca', texto: `Todavía falta que lleguen ${falta.join(' y ')}. ${rayoTxt} ${despues}`.replace(/\s+/g, ' ').trim() };
  const lejos = inicio.tormentas!.lista[0];
  const cerca = lejos ? `La tormenta más cercana está a ${n0(lejos.km)} km al ${rumbo(lejos.hacia)} y no viene hacia acá. ` : `Sin tormentas ni avisos en ${ALREDEDOR_KM} km a la redonda. `;
  return {
    tono: L && L.level >= 2 ? 'amarillo' : 'calmo', ir: lejos ? 'tormentas' : null,
    titulo: L && L.level > 0 ? 'Tranquilo por ahora, atento más tarde' : 'Todo tranquilo en tu zona',
    texto: `${cerca}${lejos ? '' : rayoTxt} ${despues}`.replace(/\s+/g, ' ').trim(),
  };
}
const NIV = { desconocido: 0, amarillo: 1, naranja: 2, rojo: 3 } as const;

/** La lectura más cercana a `t`, si hay una a `tol` ms o menos. */
export function lecturaEn(ps: PuntoHist[], t: number, i: 1 | 6, tol: number): number | null {
  let b: PuntoHist | null = null;
  for (const p of ps) if (p[i] !== null && Math.abs(p[0] - t) <= tol && (!b || Math.abs(p[0] - t) < Math.abs(b[0] - t))) b = p;
  return b ? (b[i] as number) : null;
}

/** «3° más fresco que ayer a esta hora» (de la misma estación). */
export function contraAyer(temp: number, t: number, ps: PuntoHist[]): string | null {
  const a = lecturaEn(ps, t - 24 * HORA, 1, 70 * 60_000);
  if (a === null) return null;
  const d = Math.round(temp - a);
  return d === 0 ? 'Igual que ayer a esta hora' : `${Math.abs(d)}° ${d > 0 ? 'más' : 'menos'} que ayer a esta hora`;
}

/**
 * El punto de rocío dice cuánta agua hay en el aire. Cortes de la NOAA (SciJinks,
 * scijinks.gov/what-is-humidity): 55 °F o menos, seco y agradable; hasta 65 °F, algo pegajoso; 65 °F o más, pesado.
 */
export const aire = (rocio: number) => (rocio <= 12.8 ? 'aire seco y agradable' : rocio < 18.3 ? 'algo pegajoso' : 'pesado, mucha humedad');

/** Cuánto cubren las nubes según lo que dice la estación (0 a 1), para pintar el cielo; null si no lo informa. */
export function nubes(cielo: string | null): number | null {
  if (!cielo) return null;
  const s = cielo.toLowerCase();
  if (/cubiert|lluvi|llovizn|tormenta|chaparr|nieve|precipit/.test(s)) return 1;
  if (/parcial/.test(s)) return 0.5;
  if (/algo|ligera|poco|escas/.test(s)) return 0.3;
  if (/niebla|neblina|humo/.test(s)) return 0.7;
  if (/nubl|nubos/.test(s)) return 0.85;
  if (/despejad|soleado|claro|buen/.test(s)) return 0;
  return null;
}

export function duracion(ms: number): string {
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};
export function cambioLuz(ms: number): string {
  const s = Math.round(Math.abs(ms) / 1000);
  const t = s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}` : `${s} s`;
  return s < 5 ? 'igual que ayer' : `${t} ${ms > 0 ? 'más' : 'menos'} que ayer`;
}

/** «Hoy», «Mañana» o el día de la semana. */
export const nombreDia = (f: string, i: number) => (i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : new Date(`${f}T12:00:00-03:00`).toLocaleDateString('es-AR', { weekday: 'long', timeZone: 'America/Argentina/Buenos_Aires' }).replace(/^./, (x) => x.toUpperCase()));

/** El renglón «Rayo más cercano» del inicio; null: todavía no se sabe. */
export function rayoCerca(r: NearLightning | null, at: number, now: number): { titulo: string; texto: string; cerca: boolean } | null {
  if (!r || (!r.nearest && !r.complete)) return null;
  // Lo que pasó desde que llegó el dato.
  const extra = Math.max(0, now - at) / 60_000;
  const n = r.nearest && r.nearest.km <= ALREDEDOR_KM ? r.nearest : null;
  if (!n) return { titulo: 'Sin rayos cerca', texto: `Ninguno a menos de ${ALREDEDOR_KM} km en 30 min${r.complete ? '' : ' (faltan datos)'}`, cerca: false };
  const zona = r.within ? `${r.within.n} a menos de ${SAFE_KM} km en 30 min` : `Ninguno a menos de ${SAFE_KM} km en 30 min`;
  return { titulo: `Rayo más cercano: ${n0(n.km)} km`, texto: `Hace ${n0(Math.max(1, n.minAgo + extra))} min · ${zona}${r.complete ? '' : ' (faltan datos)'}`, cerca: !!r.within };
}
