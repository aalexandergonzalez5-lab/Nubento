/**
 * Dónde se soltó el globo: una foto del mapa base (OpenStreetMap) centrada en la estación, con un aro de 150 km y el
 * recorrido estimado del globo. Se saca una vez por estación y tema; no queda un segundo mapa prendido.
 */
import { aZ, vientos, type Cuentas } from '../../shared/sondeo-calc.ts';
import type { PerfilResponse } from '../../shared/sondeos.ts';
import { esc } from '../ui/panel.ts';

export const MW = 360, MH = 236;
/** Hasta dónde vale más o menos lo que midió: criterio de Nubento para dibujar la zona. */
const RADIO_KM = 150, RADIO_PX = 88;
/** Lo que sube un globo de sondeo, aproximado. */
const SUBE_MS = 5;
type Tema = 'claro' | 'oscuro';
type E = PerfilResponse['estacion'];

const fotos = new Map<string, string>(), pidiendo = new Map<string, Promise<string | null>>();
const clave = (e: E, t: Tema) => `${e.id}-${t}`;
const temaActual = (): Tema => (document.documentElement.dataset.theme === 'oscuro' ? 'oscuro' : 'claro');

async function sacar(e: E, tema: Tema): Promise<string> {
  const [ml, { default: worker }, { loadBasemap }] = await Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'), import('../map/basemaps.ts')]);
  ml.setWorkerUrl(worker);
  const { style } = await loadBasemap(tema);
  // El nombre de la estación lo pone el dibujo, donde el recorrido no lo tapa.
  for (const l of style.layers) if (l.type === 'symbol' && l['source-layer'] === 'place' && l.id.startsWith('nb-')) l.filter = ['all', l.filter ?? true, ['!=', ['get', 'name'], e.nombre]] as typeof l.filter;
  const caja = document.createElement('div');
  caja.style.cssText = `position:fixed;left:-9999px;top:0;width:${MW}px;height:${MH}px`;
  document.body.append(caja);
  const zoom = Math.log2((40_075_016.686 * Math.cos((e.lat * Math.PI) / 180) * RADIO_PX) / (512 * RADIO_KM * 1000));
  const m = new ml.Map({ container: caja, style, center: [e.lon, e.lat], zoom, interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: 2, canvasContextAttributes: { preserveDrawingBuffer: true } });
  try {
    await new Promise<void>((ok, mal) => {
      const t = setTimeout(() => mal(new Error('el mapa tardó demasiado')), 15_000);
      m.once('idle', () => { clearTimeout(t); ok(); });
    });
    return m.getCanvas().toDataURL('image/jpeg', 0.9);
  } finally {
    m.remove();
    caja.remove();
  }
}

/** La foto, sacada ahora si hace falta. null: no se pudo (se prueba de nuevo la próxima vez). */
export function fotoDe(e: E, tema: Tema = temaActual()): Promise<string | null> {
  const k = clave(e, tema), hay = fotos.get(k);
  if (hay) return Promise.resolve(hay);
  let p = pidiendo.get(k);
  if (!p) {
    p = sacar(e, tema).then((u) => { fotos.set(k, u); return u; }, () => null).finally(() => pidiendo.delete(k));
    pidiendo.set(k, p);
  }
  return p;
}

/** Por dónde se fue el globo (km al este y al norte), según el viento que midió. */
export function deriva(d: PerfilResponse, c: Cuentas): { x: number; y: number }[] {
  const vs = vientos(d.sondeo.niveles, c.perfil), techo = vs.at(-1)?.z ?? 0, out = [{ x: 0, y: 0 }];
  if (techo < 3000) return [];
  for (let z = 0; z + 250 <= techo; z += 250) {
    const w = aZ(vs, z + 125), a = out.at(-1)!;
    if (!w) return [];
    out.push({ x: a.x + (w.u * 250) / SUBE_MS / 1000, y: a.y + (w.v * 250) / SUBE_MS / 1000 });
  }
  return out;
}

export function mapita(d: PerfilResponse, c: Cuentas, foto: string | null = fotos.get(clave(d.estacion, temaActual())) ?? null): string {
  const k = RADIO_PX / RADIO_KM, cx = MW / 2, cy = MH / 2, xs = deriva(d, c), f = (n: number) => n.toFixed(1), fin = xs.at(-1), P = (q: { x: number; y: number }) => `${f(cx + q.x * k)} ${f(cy - q.y * k)}`;
  const camino = fin && Math.hypot(fin.x, fin.y) * k > 12 ? `<path d="${xs.map((q, i) => `${i ? 'L' : 'M'}${P(q)}`).join('')}" class="mp-g"/><path d="${xs.map((q, i) => `${i ? 'L' : 'M'}${P(q)}`).join('')}" class="mp-d"/><circle cx="${f(cx + fin.x * k)}" cy="${f(cy - fin.y * k)}" r="3.6" class="mp-f"/>` : '';
  return `<svg viewBox="0 0 ${MW} ${MH}" class="sk mp" data-sk-mapa="${esc(d.estacion.id)}" role="img" aria-label="Mapa: el globo se soltó en ${esc(d.estacion.nombre)}"><defs><clipPath id="mp-c"><rect width="${MW}" height="${MH}" rx="10"/></clipPath></defs>
    <g clip-path="url(#mp-c)"><rect width="${MW}" height="${MH}" class="mp-v"/><image width="${MW}" height="${MH}" preserveAspectRatio="none"${foto ? ` href="${foto}"` : ''}/>
    <circle cx="${cx}" cy="${cy}" r="${RADIO_PX}" class="mp-z"/>${camino}<circle cx="${cx}" cy="${cy}" r="6.500" class="mp-e"/>
    <text x="${cx}" y="${fin && fin.y > 15 ? cy + 21 : cy - 12}" text-anchor="middle" class="mp-n">${esc(d.estacion.nombre)}</text>
    <text x="${cx}" y="${cy + RADIO_PX + 13}" text-anchor="middle" class="mp-t">${RADIO_KM} km</text><text x="${MW - 6}" y="${MH - 6}" text-anchor="end" class="mp-o">© OpenStreetMap · OpenFreeMap</text></g>
    <rect x=".5" y=".5" width="${MW - 1}" height="${MH - 1}" rx="10" class="sk-b"/></svg>`;
}
/** Si el mapa de la ficha todavía no tiene foto, la saca y la pone. */
export async function completarMapita(e: E) {
  const u = await fotoDe(e);
  if (u) document.querySelector(`[data-sk-mapa="${e.id}"] image`)?.setAttribute('href', u);
}
export const NOTA_MAPA = `El punto es donde se soltó el globo y el aro marca ${RADIO_KM} km a la redonda: es el aire de esa zona. La línea es por dónde se habrá ido, estimado con el viento que midió.`;
