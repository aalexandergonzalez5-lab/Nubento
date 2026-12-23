/**
 * Lluvia estimada por satélite en MapLibre: una fuente raster por cuadro de la barra de tiempo. Para animar no se
 * recargan teselas: los cuadros quedan cargados y se cambia la opacidad. El color lo pone pintor.ts.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { RAIN_CREDIT, type RainFrame, type RainProductId } from '../../shared/lluvia.ts';
import { SAT_REGION } from '../../shared/satelite.ts';
import { Fluir, movimientoEntre } from './fluir.ts';
import type { Opciones } from './options.ts';
import type { Palette } from './paletas.ts';
import { lutTipos } from './pintar.ts';
import { prepararVariante } from './pintor.ts';

/** La lluvia va debajo de los bordes de los avisos y de los nombres del mapa. */
const ABOVE = ['nb-alert-line'];
const srcId = (k: string) => `nb-lluvia-${k}`;
const FLUIR = 'nb-lluviaf';
export const frameKey = (f: RainFrame) => `${f.id}-${f.v}`;

/** Deja lista la tabla de colores y devuelve la variante (para la dirección de las teselas). */
export function variante(pal: Palette, lo: number, smooth: boolean, version: number): string {
  const oscuro = document.documentElement.dataset.theme === 'oscuro';
  return prepararVariante(`${pal.id}.${version}.${oscuro ? 'o' : 'c'}${smooth ? 's' : ''}`, smooth ? 'suave' : 'crudo', () => lutTipos(pal, lo, oscuro));
}

// ---------- capas ----------
export class LluviaLayer {
  private map: MlMap;
  private shown = new Set<string>();
  /** Cuadro a la vista (para la animación: cambiar solo dos capas por paso). */
  private visible: string | null = null;
  private opacity = -1;
  private beforeId: string | undefined;
  private grupo = '';
  private quieta = false;
  /** Como en el satélite: el paso de un cuadro al otro lo dibuja fluir.ts. */
  private fluir: Fluir | null = null;
  private fluyendo = false;

  constructor(map: MlMap) {
    this.map = map;
  }

  /** Después de cargar o cambiar el estilo del mapa (las capas se pierden con setStyle). */
  attach(fallbackBeforeId: string | undefined) {
    this.shown.clear();
    this.visible = null;
    this.beforeId = ABOVE.find((l) => this.map.getLayer(l)) ?? fallbackBeforeId;
    this.fluyendo = false;
    if (!this.map.getLayer(FLUIR)) this.map.addLayer((this.fluir = new Fluir(this.map, FLUIR)), this.beforeId);
  }

  /** Pasar de un cuadro al otro (`f` de 0 a 1); null: el cuadro real, quieto. */
  entre(p: { de: RainFrame | null; a: RainFrame | null; f: number } | null): boolean {
    const x = p?.de, y = p?.a, si = !!p && !!x && !!y && x !== y && this.shown.has(frameKey(x)) && this.shown.has(frameKey(y));
    this.fluir?.poner(si ? { a: srcId(frameKey(x)), b: srcId(frameKey(y)), f: p.f, op: this.opacity, mov: movimientoEntre(Date.parse(x.time), Date.parse(y.time)) ?? null } : null);
    if (si !== this.fluyendo) {
      this.fluyendo = si;
      if (this.visible && this.shown.has(this.visible)) this.map.setPaintProperty(srcId(this.visible), 'raster-opacity', si ? 0 : this.opacity);
    }
    return si;
  }

  private add(k: string, f: RainFrame, p: RainProductId, v: string, o: Opciones) {
    this.map.addSource(srcId(k), {
      type: 'raster',
      tiles: [`nbval://lluvia/teselas/${p}/${f.id}/{z}/{x}/{y}.png?v=${f.v}${p === 'lluvia' ? '&t=1' : ''}${o.smooth ? '&s=1' : ''}&k=${encodeURIComponent(v)}`],
      // Teselas de 256 px dibujadas a 512. Más zoom que 7 no agrega detalle: una celda mide ~2,5 km.
      tileSize: 512,
      bounds: [SAT_REGION.w, SAT_REGION.s, SAT_REGION.e, SAT_REGION.n],
      maxzoom: 7,
      attribution: RAIN_CREDIT,
    });
    this.map.addLayer(
      { id: srcId(k), type: 'raster', source: srcId(k), paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 0, delay: 0 }, 'raster-fade-duration': 0, 'raster-resampling': o.smooth ? 'linear' : 'nearest' } },
      this.beforeId && this.map.getLayer(this.beforeId) ? this.beforeId : undefined,
    );
    this.shown.add(k);
  }

  private remove(k: string) {
    if (k === this.visible) this.visible = null;
    if (this.map.getLayer(srcId(k))) this.map.removeLayer(srcId(k));
    if (this.map.getSource(srcId(k))) this.map.removeSource(srcId(k));
    this.shown.delete(k);
  }

  /** Deja en el mapa exactamente los cuadros `keep` (cargados, para animar sin esperas) y muestra solo `cur`. */
  sync(keep: RainFrame[], cur: RainFrame | null, o: Opciones, p: RainProductId, v: string) {
    if (`${p}|${v}` !== this.grupo) {
      this.clear();
      this.grupo = `${p}|${v}`;
    }
    const want = new Map(keep.map((f) => [frameKey(f), f]));
    for (const k of [...this.shown]) if (!want.has(k)) this.remove(k);
    for (const [k, f] of want) if (!this.shown.has(k)) this.add(k, f, p, v, o);
    const ver = cur ? frameKey(cur) : null;
    if (this.quieta) this.ocultas(ver);
    if (ver === this.visible && o.opacity === this.opacity) return;
    if (this.visible && this.visible !== ver && this.shown.has(this.visible)) this.map.setPaintProperty(srcId(this.visible), 'raster-opacity', 0);
    if (ver && this.shown.has(ver)) this.map.setPaintProperty(srcId(ver), 'raster-opacity', this.fluyendo ? 0 : o.opacity);
    this.visible = ver;
    this.opacity = o.opacity;
  }

  /** Si las teselas a la vista de ese cuadro ya están (para no mostrar un cuadro a medio cargar). */
  isLoaded(f: RainFrame | null) {
    return !f || !this.shown.has(frameKey(f)) || this.map.isSourceLoaded(srcId(frameKey(f)));
  }

  /** Mientras se mueve el mapa los cuadros que no se ven no bajan ni acomodan teselas: solo trabaja el que se ve. */
  congelar(si: boolean) {
    if (si === this.quieta) return;
    this.quieta = si;
    this.ocultas(this.visible);
  }
  private ocultas(menos: string | null) {
    for (const k of this.shown) if (this.map.getLayer(srcId(k))) this.map.setLayoutProperty(srcId(k), 'visibility', this.quieta && k !== menos ? 'none' : 'visible');
  }

  clear() {
    for (const k of [...this.shown]) this.remove(k);
  }
}
