/**
 * Tormentas fuertes por satélite: un anillo en cada tope que sobresale (overshooting top, Bedka y otros 2010) de la
 * imagen infrarroja del GOES-19 que corresponde a la hora que se mira. Ámbar: tope que sobresale; rojo: además con
 * rayos a menos de 10 km; segundo anillo violeta y línea punteada a la zona cálida: U/V fría (shared/topes.ts). El cálculo lo hace el servidor (server/providers/goes/topes.ts).
 *
 * El anillo mide ~10 km de radio cuando se acerca el mapa (la distancia con que se cuentan los rayos) y nunca
 * menos de unos píxeles, para que se vea alejado.
 */
import { numero } from '../../shared/formato.ts';
import type { Map as MlMap } from 'maplibre-gl';
import { ponerDatos } from '../map/datos.ts';
import { cuadroDe } from '../../shared/historia.ts';
import type { SatFrame } from '../../shared/satelite.ts';
import { historia, pedirCuadros } from './cuadros-sat.ts';
import { otHeightKm, type OtMark, type OtResponse } from '../../shared/topes.ts';

const SRC = 'nb-ot';
const L_HALO = 'nb-ot-halo';
const L_RING = 'nb-ot-ring';
const L_UV = 'nb-ot-uv';
const L_UV_LINE = 'nb-ot-uv-line';
const LAYERS = [L_UV_LINE, L_HALO, L_RING, L_UV];
export const UV_COLOR = '#e879f9';
const REFRESH_MS = 60_000;
export const OT_COLOR = '#f59e0b';
export const OT_COLOR_RAYOS = '#ef4444';

export class SatTopsLayer {
  private map: MlMap;
  private onUpdate: () => void;
  private frames: SatFrame[] = [];
  private byFrame = new Map<string, OtResponse>();
  private visible = false;
  private time: number | null = null;
  private lastFrames = 0;
  private hv = historia.v;
  private pending = new Set<string>();
  error: string | null = null;

  constructor(map: MlMap, onUpdate: () => void) {
    this.map = map;
    this.onUpdate = onUpdate;
    setInterval(() => {
      if (this.visible && !document.hidden) void this.load(true);
    }, REFRESH_MS);
  }

  attach(beforeId: string | undefined) {
    const dark = document.documentElement.dataset.theme === 'oscuro';
    if (!this.map.getSource(SRC)) this.map.addSource(SRC, { type: 'geojson', data: this.geojson() as never, attribution: 'Topes: NOAA GOES-19 (ABI, GLM) y GFS' });
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.removeLayer(id);
    // ~10 km de radio de cerca; mínimo ~5 px alejado.
    const radius = ['interpolate', ['exponential', 2], ['zoom'], 3, 5, 7, 10, 12, 311] as never;
    const color = ['case', ['>', ['get', 'f'], 0], OT_COLOR_RAYOS, OT_COLOR] as never;
    const pt = ['==', ['geometry-type'], 'Point'] as never;
    // U/V fría: línea punteada del tope a la zona cálida y un segundo anillo, más grande, alrededor del tope.
    this.map.addLayer(
      { id: L_UV_LINE, type: 'line', source: SRC, filter: ['==', ['geometry-type'], 'LineString'] as never, layout: { visibility: 'none', 'line-cap': 'round' }, paint: { 'line-color': UV_COLOR, 'line-width': 2, 'line-dasharray': [1, 2] } },
      beforeId,
    );
    this.map.addLayer(
      { id: L_HALO, type: 'circle', source: SRC, filter: pt, layout: { visibility: 'none' }, paint: { 'circle-radius': radius, 'circle-color': color, 'circle-opacity': 0.14, 'circle-stroke-color': dark ? '#020617' : '#ffffff', 'circle-stroke-width': 4, 'circle-stroke-opacity': 0.55 } },
      beforeId,
    );
    this.map.addLayer(
      { id: L_RING, type: 'circle', source: SRC, filter: pt, layout: { visibility: 'none' }, paint: { 'circle-radius': radius, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': color, 'circle-stroke-width': 2 } },
      beforeId,
    );
    this.map.addLayer(
      {
        id: L_UV,
        type: 'circle',
        source: SRC,
        filter: ['all', pt, ['==', ['get', 'uv'], 1]] as never,
        layout: { visibility: 'none' },
        paint: { 'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 3, 8, 7, 15, 12, 440] as never, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': UV_COLOR, 'circle-stroke-width': 2 },
      },
      beforeId,
    );
    this.sync();
  }

  /** Prender o apagar; `t`: hora del cuadro que se mira (null = lo último). */
  show(on: boolean, t: number | null) {
    this.visible = on;
    this.time = t;
    if (on) void this.load(false);
    this.sync();
  }

  /** La imagen que corresponde a la hora pedida (la última que empezó hasta 5 min después). */
  private frame(): SatFrame | null {
    return cuadroDe(this.frames, this.time);
  }

  /** Hora de inicio de la imagen que se muestra (como en la referencia de nubes). */
  frameTime(): string | null {
    return this.frame()?.time ?? null;
  }

  /** Lo que se muestra ahora (null: nada todavía). */
  current(): OtResponse | null {
    const f = this.frame();
    return f ? (this.byFrame.get(f.id) ?? null) : null;
  }

  /** ¿Ya están los topes de la hora que se mira? (Si el pedido falló, se sigue sin ellos.) */
  listo(): boolean {
    const f = this.visible ? this.frame() : null;
    return !f || !this.pending.has(f.id);
  }

  private async load(force: boolean) {
    try {
      if (force || Date.now() - this.lastFrames > REFRESH_MS || this.hv !== historia.v) {
        this.lastFrames = Date.now();
        this.hv = historia.v;
        this.frames = (await pedirCuadros()).frames;
      }
      const f = this.frame();
      if (!f) return;
      const newest = f === this.frames[this.frames.length - 1];
      // La más nueva se vuelve a pedir (llegan rayos nuevos); las viejas no cambian.
      if ((this.byFrame.has(f.id) && !(force && newest)) || this.pending.has(f.id)) return this.sync();
      this.pending.add(f.id);
      try {
        const r = (await (await fetch(`/api/satelite/topes?id=${f.id}`)).json()) as OtResponse;
        this.byFrame.set(f.id, r);
        while (this.byFrame.size > 90) this.byFrame.delete(this.byFrame.keys().next().value!);
        this.error = null;
      } finally {
        this.pending.delete(f.id);
      }
    } catch (e) {
      this.error = (e as Error).message;
    }
    this.sync();
    this.onUpdate();
  }

  private geojson() {
    const r = this.visible ? this.current() : null;
    return {
      type: 'FeatureCollection' as const,
      features: (r?.tops ?? []).flatMap((t) => [
        { type: 'Feature' as const, properties: { f: t.flashes ?? 0, uv: t.uv ? 1 : 0 }, geometry: { type: 'Point' as const, coordinates: [t.lon, t.lat] } as { type: string; coordinates: unknown } },
        ...(t.uv ? [{ type: 'Feature' as const, properties: { f: 0, uv: 1 }, geometry: { type: 'LineString' as const, coordinates: [[t.lon, t.lat], [t.uv.lon, t.uv.lat]] } as { type: string; coordinates: unknown } }] : []),
      ]),
    };
  }

  private sync() {
    if (!this.map.getSource(SRC)) return;
    ponerDatos(this.map, SRC, this.geojson());
    for (const id of LAYERS) if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', this.visible ? 'visible' : 'none');
    // Si cambió la hora y esa imagen no está, pedirla.
    const f = this.visible ? this.frame() : null;
    if (f && !this.byFrame.has(f.id) && !this.pending.has(f.id)) void this.load(false);
  }

  /** El tope más cercano a menos de `km` (para la lectura del punto). */
  near(lng: number, lat: number, km = 15): OtMark | null {
    const r = this.visible ? this.current() : null;
    let best: OtMark | null = null, bd = km;
    const cos = Math.cos((lat * Math.PI) / 180);
    for (const t of r?.tops ?? []) {
      const d = Math.hypot((t.lon - lng) * 111.32 * cos, (t.lat - lat) * 111.32);
      if (d <= bd) (bd = d), (best = t);
    }
    return best;
  }
}

const C = (k: number) => Math.round(k - 273.15);
const km1 = (x: number) => numero(x, 1);

/** Texto corto de un tope: temperatura, cuánto sobresale y sus rayos. */
export function otText(t: OtMark): { v: string; sub: string } {
  const [a, b] = otHeightKm(t);
  const rayos = t.flashes === null ? 'sin rayos de esa hora' : t.flashes ? `${t.flashes} rayos en 10 min` : 'sin rayos cerca';
  return { v: `${C(t.btK)} °C`, sub: `~${km1(a)}–${km1(b)} km sobre el yunque · ${rayos}${t.uv ? ` · U fría (zona ${Math.round(t.uv.diffK)} °C más cálida a ${Math.round(t.uv.km)} km)` : ''}` };
}

/** Leyenda: qué es cada anillo y cuántos hay. */
export function otLegendHtml(r: OtResponse | null, when: string): string {
  const n = r?.tops.length ?? 0;
  const conRayos = r?.tops.filter((t) => (t.flashes ?? 0) > 0).length ?? 0;
  const conUv = r?.tops.filter((t) => t.uv).length ?? 0;
  const ring = (c: string) => `<i style="display:inline-block;width:10px;height:10px;border-radius:50%;border:2px solid ${c};margin-right:4px;vertical-align:-1px"></i>`;
  const state = !r
    ? 'Buscando…'
    : r.reason
      ? `Sin datos: ${r.reason}.`
      : n
        ? `${n} en la imagen de las ${when}${conRayos ? `, ${conRayos} con rayos` : ''}${conUv ? `, ${conUv} con U fría` : ''}.`
        : `Ninguno en la imagen de las ${when}.`;
  return `<div class="rl-sat"><div class="rl-title"><span class="rl-t">Tormentas fuertes <span class="muted">(satélite)</span></span></div><div class="rl-types"><span>${ring(OT_COLOR)}Tope que sobresale</span><span>${ring(OT_COLOR_RAYOS)}Con rayos</span><span>${ring(UV_COLOR)}U/V fría</span></div><div class="rl-words rl-static">${state} Tope que atraviesa la tropopausa: corriente ascendente muy fuerte, la que sostiene el granizo. U/V fría: zona más cálida viento abajo del tope, encerrada por yunque frío (el viento de arriba rodea al tope); en EE.UU. 3 de cada 4 tormentas así dieron tiempo severo. Métodos de Bedka y otros (2010) con el GOES-19 y el GFS.</div></div>`;
}
