/** El piso del 3D: fotos del mapa (satélite sin nubes de EOX, con los límites) sacadas con un mapa escondido, una por vez. */
import type { Map as MlMap } from 'maplibre-gl';
import type { Caja } from './gl.ts';

export class Suelo {
  private m: MlMap | null = null;
  private caja = document.createElement('div');
  private cola: Promise<unknown> = Promise.resolve();
  private fin = false;
  private px: number;
  constructor(px: number) {
    this.px = px;
  }

  private async mapa(): Promise<MlMap> {
    if (this.m) return this.m;
    const [ml, { default: worker }, { loadBasemap }] = await Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'), import('../map/basemaps.ts')]);
    ml.setWorkerUrl(worker);
    const { style } = await loadBasemap('oscuro', true, 'foto', 'pocos');
    if (this.fin) throw new Error('cerrado');
    // Los nombres y los puntos de las ciudades van aparte, derechos: pintados en el piso se leerían de costado o al revés.
    style.layers = style.layers.filter((l) => l.type !== 'symbol' && l.type !== 'circle');
    this.caja.style.cssText = `position:fixed;left:-9999px;top:0;width:${this.px}px;height:${this.px}px`;
    document.body.append(this.caja);
    return (this.m = new ml.Map({ container: this.caja, style, center: [-60, -36], zoom: 3, interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: 1, renderWorldCopies: false, maxTileCacheSize: 40, canvasContextAttributes: { preserveDrawingBuffer: true } }));
  }

  /** Un cuadrado de `ancho` km centrado en el lugar. Se usa enseguida: la próxima foto pisa a esta. */
  foto(lon: number, lat: number, ancho: number, usar: (img: HTMLCanvasElement, c: Caja) => void, espera = 9000): Promise<void> {
    const p = this.cola.catch(() => undefined).then(async () => {
      const m = await this.mapa();
      m.jumpTo({ center: [lon, lat], zoom: Math.log2((40_075.016686 * Math.cos((lat * Math.PI) / 180) * this.px) / (512 * ancho)) });
      // Con mala conexión se usa lo que haya llegado: el piso es de adorno.
      await new Promise<void>((ok) => { const t = setTimeout(ok, espera); m.once('idle', () => { clearTimeout(t); ok(); }); m.triggerRepaint(); });
      if (this.fin) return;
      const b = m.getBounds();
      usar(m.getCanvas(), { w: b.getWest(), s: b.getSouth(), e: b.getEast(), n: b.getNorth() });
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
