/** El piso del 3D: fotos del mapa (satélite sin nubes de EOX, con los límites) sacadas con un mapa escondido, una por vez. */
import type { LayerSpecification, Map as MlMap } from 'maplibre-gl';
import type { Caja } from './gl.ts';

export class Suelo {
  private m: MlMap | null = null;
  private caja = document.createElement('div');
  private cola: Promise<unknown> = Promise.resolve();
  private fin = false;
  private px: number;
  /** De noche, de lejos: las luces de las ciudades vistas del espacio. */
  noche = false;
  constructor(px: number) {
    this.px = px;
  }

  private async mapa(): Promise<MlMap> {
    if (this.m) return this.m;
    const [ml, { default: worker }, { loadBasemap }] = await Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'), import('../map/basemaps.ts')]);
    ml.setWorkerUrl(worker);
    const { style } = await loadBasemap('oscuro', true, 'foto', 'pocos');
    if (this.fin) throw new Error('cerrado');
    // Black Marble 2016, de la NASA: de uso libre, citándola.
    style.sources['td-luces'] = { type: 'raster', tiles: ['https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png'], tileSize: 256, maxzoom: 8 };
    // Los nombres y los puntos de las ciudades van aparte, derechos: pintados en el piso se leerían de costado o al revés.
    style.layers = style.layers.filter((l) => l.type !== 'symbol' && l.type !== 'circle');
    // Encima de los límites, que de noche quedan apenas marcados: si no, taparían las luces.
    style.layers.push({ id: 'td-luces', type: 'raster', source: 'td-luces', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.8 } });
    // Qué hay en cada lugar, en colores puros: barrio rojo, monte verde, agua azul. Se prenden solo para esa foto.
    const que = (id: string, capa: string, color: string, clases?: string[]) => ({ id: `td-${id}`, type: 'fill', source: 'openmaptiles', 'source-layer': capa, layout: { visibility: 'none' }, paint: { 'fill-color': color, 'fill-antialias': false }, ...(clases ? { filter: ['match', ['get', 'class'], clases, true, false] } : {}) }) as LayerSpecification;
    style.layers.push({ id: 'td-nada', type: 'background', layout: { visibility: 'none' }, paint: { 'background-color': '#000' } }, que('barrio', 'landuse', '#f00', ['residential', 'suburb', 'quarter', 'neighbourhood', 'commercial', 'retail', 'industrial']), que('monte', 'landcover', '#0f0', ['wood', 'forest']), que('agua', 'water', '#00f'));
    this.caja.style.cssText = `position:fixed;left:-9999px;top:0;width:${this.px}px;height:${this.px}px`;
    document.body.append(this.caja);
    const m = new ml.Map({ container: this.caja, style, center: [-60, -36], zoom: 3, interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: 1, renderWorldCopies: false, maxTileCacheSize: 40, canvasContextAttributes: { preserveDrawingBuffer: true } });
    // Hasta que no está el estilo no se pueden prender ni apagar capas.
    await new Promise((ok) => m.once('style.load', ok));
    if (this.fin) { m.remove(); throw new Error('cerrado'); }
    return (this.m = m);
  }

  /** Un cuadrado de `ancho` km centrado en el lugar. Se usa enseguida: la próxima foto pisa a esta. */
  foto(lon: number, lat: number, ancho: number, usar: (img: HTMLCanvasElement, c: Caja, noche: boolean) => void, tipos?: (img: HTMLCanvasElement) => void, espera = 9000): Promise<void> {
    const p = this.cola.catch(() => undefined).then(async () => {
      const m = await this.mapa();
      m.jumpTo({ center: [lon, lat], zoom: Math.log2((40_075.016686 * Math.cos((lat * Math.PI) / 180) * this.px) / (512 * ancho)) });
      // Con mala conexión se usa lo que haya llegado: el piso es de adorno.
      const lista = () => new Promise<void>((ok) => { const t = setTimeout(ok, espera); m.once('idle', () => { clearTimeout(t); ok(); }); m.triggerRepaint(); });
      const noche = this.noche && !tipos;
      m.setLayoutProperty('td-luces', 'visibility', noche ? 'visible' : 'none');
      if (tipos) {
        const ver = (v: 'visible' | 'none') => ['nada', 'barrio', 'monte', 'agua'].forEach((k) => m.setLayoutProperty(`td-${k}`, 'visibility', v));
        ver('visible');
        await lista();
        if (this.fin) return;
        tipos(m.getCanvas());
        ver('none');
      }
      await lista();
      if (this.fin) return;
      const b = m.getBounds();
      usar(m.getCanvas(), { w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() }, noche);
    });
    this.cola = p;
    return p;
  }

  cerrar() {
    this.fin = true;
    this.m?.remove();
    this.caja.remove();
  }
}
