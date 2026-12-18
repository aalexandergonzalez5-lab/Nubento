/**
 * Aviso de rayos cerca de tu ubicación (solo si la compartiste con «Mi ubicación»): el rayo más cercano de la última
 * media hora y, si cayó alguno a 16 km o menos, cuánto falta para que pasen 30 min desde el último (la regla del
 * Servicio Meteorológico de EE.UU.: si se oye el trueno, se está al alcance; esperar 30 min a cubierto). Se pregunta
 * cada 30 s mientras la página está a la vista. Tocar el aviso lleva al rayo.
 */
import type { Map as MlMap } from 'maplibre-gl';
import { SAFE_KM, SAFE_WAIT_MIN, type NearLightning } from '../../shared/rayos.ts';

const POLL_MS = 30_000;
/** Más lejos que esto no se muestra nada (no es noticia). */
const SHOW_KM = 100;

const n1 = (x: number) => x.toLocaleString('es-AR', { maximumFractionDigits: 0 });

export class NearLightningChip {
  private map: MlMap;
  private el = document.createElement('button');
  private user: { lon: number; lat: number } | null = null;
  private data: NearLightning | null = null;
  private at = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(map: MlMap) {
    this.map = map;
    this.el.type = 'button';
    this.el.className = 'near-ray';
    this.el.hidden = true;
    this.el.addEventListener('click', () => {
      const n = this.data?.nearest;
      if (n && this.user)
        this.map.fitBounds(
          [
            [Math.min(n.lon, this.user.lon), Math.min(n.lat, this.user.lat)],
            [Math.max(n.lon, this.user.lon), Math.max(n.lat, this.user.lat)],
          ],
          { padding: 90, maxZoom: 10, duration: 700 },
        );
    });
    map.getContainer().append(this.el);
    document.addEventListener('visibilitychange', () => !document.hidden && this.user && void this.load());
  }

  setUser(p: { lon: number; lat: number } | null) {
    this.user = p;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (!p) return void (this.el.hidden = true);
    void this.load();
    this.timer = setInterval(() => {
      if (!document.hidden) void this.load();
      else this.render();
    }, POLL_MS);
  }

  private async load() {
    if (!this.user) return;
    try {
      const r = await fetch(`/api/rayos/cerca?lon=${this.user.lon.toFixed(2)}&lat=${this.user.lat.toFixed(2)}`);
      if (!r.ok) return;
      this.data = (await r.json()) as NearLightning;
      this.at = Date.now();
    } catch {
      /* sin red: queda lo anterior */
    }
    this.render();
  }

  private render() {
    const d = this.data;
    // Lo que pasó desde la respuesta, para que la cuenta regresiva avance.
    const extra = (Date.now() - this.at) / 60_000;
    if (d?.within) {
      const ago = d.within.lastMin + extra;
      const left = Math.max(0, Math.ceil(SAFE_WAIT_MIN - ago));
      this.el.className = 'near-ray danger';
      this.el.title = `${d.within.n} rayos a menos de ${SAFE_KM} km en 30 min. Ubicación del rayo aproximada (±10 km). Tocá para verlo.`;
      this.el.innerHTML = `<b>⚡ Rayo a ${n1(d.nearest?.km ?? d.within.km)} km de vos · hace ${n1(Math.max(1, ago))} min</b><span class="nr-tip">${
        left ? `Quedate bajo techo: <b>faltan ${left} min</b> (30 min sin rayos cerca)` : 'Pasaron 30 min del último rayo cerca'
      }</span>`;
      this.el.hidden = false;
      return;
    }
    if (d?.nearest && d.nearest.km <= SHOW_KM) {
      this.el.className = 'near-ray';
      this.el.title = 'Ubicación del rayo aproximada (±10 km). Tocá para verlo.';
      this.el.innerHTML = `<b>⚡ Rayo más cercano: ${n1(d.nearest.km)} km · hace ${n1(Math.max(1, d.nearest.minAgo + extra))} min</b><span>ninguno a menos de ${SAFE_KM} km en 30 min${d.complete ? '' : ' (faltan datos)'}</span>`;
      this.el.hidden = false;
      return;
    }
    this.el.hidden = true;
  }
}
