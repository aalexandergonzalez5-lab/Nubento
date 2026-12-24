/** El piso de la maqueta: una foto del mapa (satélite sin nubes de EOX) alrededor del lugar. Se saca y se cierra. */
export interface Piso { img: HTMLCanvasElement; n: number; s: number; ancho: number }

export async function sacarPiso(lon: number, lat: number, km: number, px: number, nombres: boolean): Promise<Piso | null> {
  const [ml, { default: worker }, { loadBasemap }] = await Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'), import('../map/basemaps.ts')]);
  ml.setWorkerUrl(worker);
  const { style } = await loadBasemap('oscuro', true, 'foto', 'pocos'), ancho = km * 2.3, caja = document.createElement('div');
  if (!nombres) style.layers = style.layers.filter((l) => l.type !== 'symbol');
  caja.style.cssText = `position:fixed;left:-9999px;top:0;width:${px}px;height:${px}px`;
  document.body.append(caja);
  const zoom = Math.log2((40_075.016686 * Math.cos((lat * Math.PI) / 180) * px) / (512 * ancho));
  const m = new ml.Map({ container: caja, style, center: [lon, lat], zoom, interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: 1, canvasContextAttributes: { preserveDrawingBuffer: true } });
  try {
    // Con mala conexión se usa lo que haya llegado: el piso es de adorno.
    await new Promise<void>((ok) => { const t = setTimeout(ok, 12_000); m.once('idle', () => { clearTimeout(t); ok(); }); });
    const c = document.createElement('canvas'), b = m.getBounds();
    c.width = c.height = px;
    c.getContext('2d')!.drawImage(m.getCanvas(), 0, 0, px, px);
    return { img: c, n: b.getNorth(), s: b.getSouth(), ancho };
  } catch {
    return null;
  } finally {
    m.remove();
    caja.remove();
  }
}
