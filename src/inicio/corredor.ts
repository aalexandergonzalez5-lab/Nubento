/**
 * La pestaña «Climatología». Los mapas del satélite y la lluvia (mapas-clima.ts), El Niño, la oscilación antártica y la de Madden-Julian (oscilaciones.ts), y el corredor de
 * tornados de Sudamérica con los registrados. Va aparte del mapa de tiempo severo para que nadie lo tome como un riesgo de hoy. Se baja recién al abrirla.
 */
import { Oscilaciones } from './oscilaciones.ts';
import type { MapasClima } from '../../shared/mapas-clima.ts';
import { MapasSatelite, type Lugar } from './mapas-clima.ts';
import { AntesYAhora } from './historia.ts';
import type { Tema } from './oscilaciones-texto.ts';
import { FondoRiesgo } from './riesgo-mapa.ts';
import { cuandoHtml, fichaReal, REALES, ZONA } from './corredor-texto.ts';

const HORA = 3600_000;

export class Climatologia {
  private fondo: FondoRiesgo | null = null;
  private host: HTMLElement;
  private tor: HTMLElement;
  private osc: Oscilaciones;

  private sat: MapasSatelite;
  private satCaja = document.createElement('div');
  private his: AntesYAhora;
  private hisCaja = document.createElement('div');
  private at = 0;
  private busy = false;

  constructor(host: HTMLElement, lugar: () => Lugar | null) {
    this.host = host;
    const osc = document.createElement('div'), tor = document.createElement('div');
    this.tor = tor;
    tor.hidden = true;
    host.replaceChildren(osc, this.hisCaja, this.satCaja, tor);
    this.his = new AntesYAhora(this.hisCaja, lugar);
    this.sat = new MapasSatelite(this.satCaja, lugar);
    this.osc = new Oscilaciones(osc, (t) => this.tema(t));
    tor.innerHTML = `<h2>Corredor de tornados</h2><p class="ini-sub">Los que ya pasaron, entre 1992 y 2020. <b>Es historia, no un pronóstico.</b></p>
    <div class="mr-caja"><div class="mr-map" role="img" aria-label="El corredor de tornados de Sudamérica y los que ya pasaron. Abajo están los meses y las horas."></div><span class="mr-osm"><a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>, datos de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a></span><div class="mr-bot"><button type="button" data-cz="1" aria-label="Acercar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg></button><button type="button" data-cz="-1" aria-label="Alejar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/></svg></button></div></div>
    <div class="sv-ley"><span><i class="cor"></i>Corredor</span><span><i class="real"></i>Tornados que ya pasaron</span></div><div data-c="ficha"></div><div>${cuandoHtml()}</div>`;
    host.addEventListener('click', (e) => {
      const t = e.target as HTMLElement, z = t.closest<HTMLElement>('[data-cz]')?.dataset.cz;
      if (z) this.fondo?.map.easeTo({ zoom: this.fondo.map.getZoom() + Number(z), duration: 280 });
      if (t.closest('[data-rx]')) this.ficha([]);
    });
  }
  private ficha(ks: number[]) {
    this.tor.querySelector('[data-c="ficha"]')!.innerHTML = ks.length ? fichaReal(ks) : '';
  }
  private tema(t: Tema) {
    this.tor.hidden = t !== 'tornados';
    this.satCaja.hidden = t !== 'mapas';
    this.hisCaja.hidden = t !== 'historia';
    if (t === 'historia') this.his.ver();
    else this.his.soltar();
    if (t === 'mapas') this.sat.ver();
    else this.sat.soltar();
    if (t === 'tornados') this.mapa();
  }
  ver(): void {
    this.osc.ver();
    this.tema(this.osc.tema);
    if (this.busy || Date.now() - this.at < HORA) return;
    this.busy = true;
    this.sat.espera('Cargando los mapas…');
    void fetch('/api/clima/mapas')
      .then(async (r) => {
        if (r.status === 503) { this.sat.espera('Los mapas se están armando por primera vez. Tardan un minuto.'); setTimeout(() => this.host.offsetParent && this.ver(), 15_000); return; }
        if (!r.ok) throw new Error('mapas');
        const d = (await r.json()) as MapasClima;
        this.at = Date.now();
        this.sat.datos(d);
        this.osc.satelite(d);
        this.tema(this.osc.tema);
      })
      .catch(() => this.sat.espera('No se pudieron cargar los mapas. Salí y volvé a entrar para probar de nuevo.'))
      .finally(() => { this.busy = false; });
  }
  /** Con el mapa ya a la vista: necesita saber cuánto mide. */
  private mapa() {
    if (this.fondo) return;
    const el = this.tor.querySelector<HTMLElement>('.mr-map')!;
    try {
      this.fondo = new FondoRiesgo(el, [-75.4, -43.2, -47, -20.8], 0);
    } catch {
      el.innerHTML = '<p>Este navegador no puede mostrar el mapa.</p>';
      return;
    }
    this.fondo.corredor({ zona: ZONA, reales: REALES });
    this.fondo.map.on('click', (e) => this.ficha(this.fondo!.realesEn(e.point)));
  }
}
